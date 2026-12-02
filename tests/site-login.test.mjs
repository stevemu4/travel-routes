import test from 'node:test';
import assert from 'node:assert/strict';
import {middleware} from '../middleware.js';
import {makeApi} from '../server/sync-api.mjs';
import {authenticatedResponse} from '../server/auth-session.mjs';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {staticCacheControl} from '../server/static-cache.mjs';
import * as guestPolicy from '../server/guest-policy.mjs';
const origin='https://travel.test';
async function fixture(){
 const data=new Map();let clock=Date.now();
 const store={get:async k=>structuredClone(data.get(k)||null),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},delete:async k=>data.delete(k),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})};
 const api=makeApi(store,{rateLimit:false,now:()=>clock});
 const call=async(path,body,cookie='')=>api(new Request(origin+'/api/cloud/'+path,{method:body?'POST':'GET',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','X-Travel-Request':'1'},...(body?{body:JSON.stringify(body)}:{})}));
 const gate=async(path,cookie='',accept='application/json',fetchSession=(url,opts)=>api(new Request(url,opts)))=>middleware({request:new Request(origin+path,{headers:{Cookie:cookie,Accept:accept}}),next:async()=>path.startsWith('/api/cloud/routes')?api(new Request(origin+path,{headers:{Cookie:cookie}})):new Response('protected itinerary')},fetchSession);
 return {data,store,call,gate,advance:ms=>{clock+=ms;}};
}
test('default deny covers pages, raw itinerary exports, demos, unknown paths and APIs; public shell has no trip data',async()=>{
 const f=await fixture();
 for(const path of ['/','/iceland/','/iceland/index.html','/expenses/demo/','/assets/itinerary-data.js?v=old','/assets/catalog-data.js','/api/cloud/routes','/api/weather?trip=iceland','/api/rates','/unknown','/login/../iceland/','/assets/%69tinerary-data.js']){
  const r=await f.gate(path);assert.equal(r.status,401,path);assert.doesNotMatch(await r.text(),/protected itinerary/);assert.match(r.headers.get('Cache-Control'),/no-store/);
 }
 const redirect=await f.gate('/iceland/?day=2','','text/html');assert.equal(redirect.status,303);assert.equal(redirect.headers.get('Location'),'/login/?next=%2Ficeland%2F%3Fday%3D2');
 for(const path of ['/login/','/login/index.html','/assets/login.js?v=x','/assets/login.css','/sw.js?v=7','/api/cloud/me','/api/cloud/login','/api/cloud/register','/api/cloud/recover','/api/cloud/logout'])assert.equal((await f.gate(path)).status,200,path);
 const html=await readFile(new URL('../dist/login/index.html',import.meta.url),'utf8');assert.doesNotMatch(html,/TRIP\s*=|TRAVEL_PUBLIC_ROUTES|iceland|brussels|paris/);
});
test('real opaque sessions gate resources; fake, expired, logged-out, recovered and suspended sessions fail',async()=>{
 const f=await fixture(),registered=await f.call('register',{name:'gate_user',password:'test-password'}),cookie=registered.headers.get('Set-Cookie').split(';')[0],user=await registered.json();
 assert.equal((await f.gate('/assets/itinerary-data.js',cookie)).status,200);
 assert.equal((await f.gate('/', '__Host-travel_session='+'a'.repeat(43))).status,401);
 assert.equal((await f.call('routes')).status,401);assert.equal((await f.call('routes',null,cookie)).status,200);
 assert.equal((await authenticatedResponse(f.store,new Request(origin+'/api/weather'),()=>{throw new Error('must not call upstream');})).status,401);
 f.data.set('account-status/'+user.user.id,{disabled:true,version:'disabled'});assert.equal((await f.gate('/',cookie)).status,401);f.data.delete('account-status/'+user.user.id);
 const reset=await f.call('recover',{name:'gate_user',password:'changed-password',recoveryCode:user.recoveryCode});assert.equal(reset.status,200);assert.equal((await f.gate('/',cookie)).status,401);
 const newCookie=reset.headers.get('Set-Cookie').split(';')[0];assert.equal((await f.gate('/',newCookie)).status,200);await f.call('logout',{},newCookie);assert.equal((await f.gate('/',newCookie)).status,401);
 const login=await f.call('login',{name:'gate_user',password:'changed-password'}),last=login.headers.get('Set-Cookie').split(';')[0];f.advance(31*86400000);assert.equal((await f.gate('/',last)).status,401);
});
test('session dependency failures fail closed and successful responses cannot be shared-cached',async()=>{
 const f=await fixture(),cookie='__Host-travel_session='+'a'.repeat(43);
 for(const fetch of [async()=>{throw new Error('offline');},async()=>Response.json({error:'failed'},{status:503}),async()=>new Response('invalid')])assert.equal((await f.gate('/',cookie,'text/html',fetch)).status,503);
 const r=await f.gate('/',cookie,'text/html',async(url,options)=>{assert.equal(new URL(url).href,origin+'/api/cloud/me');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');return Response.json({user:{id:'valid',name:'valid'}});});
 assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/private, no-store/);assert.equal(r.headers.get('CDN-Cache-Control'),'no-store');assert.match(r.headers.get('Vary'),/Cookie/);
});
test('worker deletes legacy travel caches, locks open clients and never serves cached content offline',async()=>{
 const handlers={},removed=[],navigated=[],calls=[];
 const context={URL,Response,AbortSignal,self:{location:{origin},skipWaiting(){},addEventListener:(name,fn)=>handlers[name]=fn,clients:{claim:async()=>{},matchAll:async()=>[{url:origin+'/iceland/#day=2',navigate:async url=>navigated.push(url)},{url:origin+'/login/',navigate:async()=>{throw new Error('login loop');}}]}},caches:{keys:async()=>['travel-routes-v33','travel-routes-old','other-app'],delete:async key=>removed.push(key)},fetch:async(...args)=>{calls.push(args);throw new Error('offline');}};
 vm.createContext(context);vm.runInContext(await readFile(new URL('../dist/sw.js',import.meta.url),'utf8'),context);
 let pending;handlers.activate({waitUntil:p=>pending=p});await pending;
 assert.deepEqual(removed,['travel-routes-v33','travel-routes-old']);assert.equal(navigated[0],'/login/?next=%2Ficeland%2F%23day%3D2');assert.equal(calls.length,0);
 for(const path of ['/iceland/','/assets/itinerary-data.js']){handlers.fetch({request:{method:'GET',url:origin+path,mode:path.endsWith('/')?'navigate':'cors'},respondWith:p=>pending=p});const r=await pending;assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/TRIP\s*=|Iceland|冰岛/);assert.equal(calls.at(-1)[1].cache,'no-store');}
 let intercepted=false;handlers.fetch({request:{url:origin+'/api/cloud/me',method:'GET'},respondWith:()=>{intercepted=true;}});assert.equal(intercepted,false);
 let reply;handlers.message({data:{type:'CACHE_ROUTE',path:'/iceland/'},ports:[{postMessage:r=>reply=r}]});assert.equal(reply.ok,false);
});

test('edge runtime without Response.json still denies anonymous requests and middleware exceptions fail closed',async()=>{
 const source=(await readFile(new URL('../middleware.js',import.meta.url),'utf8')).replace(/^import .*\.mjs';\n/gm,'').replaceAll('export ','');
 class EdgeResponse extends Response {}
 Object.defineProperty(EdgeResponse,'json',{value:undefined});
 const context=vm.createContext({...guestPolicy,staticCacheControl,URL,Headers,Response:EdgeResponse,fetch:async()=>{throw new Error('unexpected fetch');},setTimeout,clearTimeout});
 vm.runInContext(source,context);
 const denied=await context.middleware({request:new Request(origin+'/assets/itinerary-data.js'),next:()=>{throw new Error('must not reach assets');}});
 assert.equal(denied.status,401);assert.match(denied.headers.get('Cache-Control'),/no-store/);
 const failed=await context.middleware({request:new Request(origin+'/login/'),next:()=>{throw new Error('platform failure');}});
 assert.equal(failed.status,503);
});
