import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {makeApi} from '../server/sync-api.mjs';
import {middleware} from '../middleware.js';
import {staticCacheControl} from '../server/static-cache.mjs';
import {JSDOM} from 'jsdom';
const origin='https://travel.test';
async function fixture(){
 const data=new Map(),reads=[];
 const store={get:async k=>{reads.push(k);return structuredClone(data.get(k)||null);},setJSON:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})};
 const api=makeApi(store,{rateLimit:false});
 const response=await api(new Request(origin+'/api/cloud/register',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Travel-Request':'1'},body:JSON.stringify({name:'speed_user',password:'test-password'})}));
 const cookie=response.headers.get('set-cookie').split(';')[0],user=(await response.json()).user;
 const request=path=>new Request(origin+path,{headers:{Cookie:cookie}});
 return {data,reads,api,cookie,user,request};
}
test('a combined identity/access read checks each auth record once and always observes later revocation',async()=>{
 const f=await fixture();f.reads.length=0;
 const request=f.request('/api/cloud/me?trip=faroe');
 const r=await f.api(request);assert.equal(r.status,200);const value=await r.json();assert.equal(value.access.allowed,true);assert.equal(value.user.id,f.user.id);
 assert.equal(f.reads.filter(k=>k.startsWith('sessions/')).length,1);assert.equal(f.reads.filter(k=>k.startsWith('users/')).length,1);assert.equal(f.reads.filter(k=>k.startsWith('account-status/')).length,1);
 f.data.set('account-status/'+f.user.id,{disabled:true,version:'revoked'});
 const revoked=await f.api(request);assert.equal((await revoked.json()).user,null);
});
test('combined identity/access respects private visibility for members and guests',async()=>{
 const f=await fixture();f.data.set('route-catalog/v1/preview/000000000001.json',{revision:1,custom:[],archived:[],access:{faroe:{visibility:'private'}}});
 assert.equal((await f.api(f.request('/api/cloud/me?trip=faroe'))).status,404);
 assert.equal((await f.api(new Request(origin+'/api/cloud/me?trip=faroe',{headers:{Cookie:'__Host-travel_guest=1'}}))).status,404);
 assert.equal((await f.api(f.request('/api/cloud/me?trip=iceland'))).status,200);
});
test('HTML validates identity and route access in one hop; Cloud APIs remain authenticated by their owning handler',async()=>{
 const f=await fixture(),calls=[];
 const r=await middleware({request:f.request('/faroe/'),next:async()=>new Response('route')},async(url,opts)=>{calls.push(new URL(url).pathname+new URL(url).search);return f.api(new Request(url,opts));});
 assert.equal(r.status,200);assert.deepEqual(calls,['/api/cloud/me?trip=faroe']);
 for(const cookie of ['', '__Host-travel_guest=1']){
  const request=new Request(origin+'/api/cloud/vault',{headers:{Cookie:cookie}});
  const r=await middleware({request,next:()=>f.api(request)},()=>{throw Error('redundant edge session check');});assert.equal(r.status,cookie?403:401);
 }
});
test('only allowlisted generic assets may use private browser caching, and authentication still guards their first fetch',async()=>{
 const f=await fixture(),path='/assets/trip.css?v=123456789a';
 const r=await middleware({request:f.request(path),next:async()=>new Response('css')},(url,opts)=>f.api(new Request(url,opts)));
 assert.match(r.headers.get('Cache-Control'),/private, max-age=31536000, immutable/);assert.equal(r.headers.get('CDN-Cache-Control'),'no-store');
 assert.equal((await middleware({request:new Request(origin+path),next:()=>{throw Error('anonymous');}})).status,401);
 for(const path of ['/faroe/','/guest/faroe/','/api/cloud/me','/assets/photo-credits.html','/assets/itinerary-data.js?v=123456789a','/assets/unknown.js?v=123456789a','/assets/trip.css?v=old'])assert.equal(staticCacheControl(new Request(origin+path)),null,path);
});
test('browser starts the combined check before DOMContentLoaded and does not repeat it at initial pageshow',async()=>{
 const dom=new JSDOM('<html data-session-pending><body></body></html>',{url:origin+'/faroe/',runScripts:'outside-only'}),w=dom.window,calls=[];let release;
 w.AbortSignal=AbortSignal;w.setInterval=()=>0;w.fetch=async url=>{calls.push(url);await new Promise(r=>release=r);return Response.json({user:{id:'u',name:'test'},guest:false,access:{allowed:true}});};
 w.eval(await readFile(new URL('../assets/session-gate.js',import.meta.url),'utf8'));assert.deepEqual(calls,['/api/cloud/me?trip=faroe']);
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));release();await new Promise(r=>setTimeout(r,10));w.dispatchEvent(new w.Event('pageshow'));await new Promise(r=>setTimeout(r,10));
 assert.equal(calls.length,1);assert(!w.document.documentElement.hasAttribute('data-session-pending'));assert.equal(w.document.querySelector('[data-site-account]').textContent,'test');w.close();
});
