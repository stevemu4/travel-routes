import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {makeApi} from '../server/sync-api.mjs';
import {middleware} from '../middleware.js';
import {authorizedEditedStop} from '../server/route-edits.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
async function fixture(){
 const data=new Map(),store={get:async k=>structuredClone(data.get(k)||null),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},delete:async k=>data.delete(k)};
 let api=makeApi(store,{rateLimit:false});
 const request=(path,{cookie='',body,method=body?'POST':'GET',host='preview.test'}={})=>new Request('https://'+host+'/api/cloud/'+path,{method,headers:{Origin:'https://'+host,Cookie:cookie,'Content-Type':'application/json','X-Travel-Request':'1'},...(body?{body:JSON.stringify(body)}:{})});
 const call=async(...args)=>{const r=await api(request(...args));return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const owner=await call('register',{body:{name:'cola',password:'test-password'}}),reader=await call('register',{body:{name:'reader',password:'test-password'}});
 api=makeApi(store,{rateLimit:false,adminNames:['cola']});
 const gate=(path,cookie)=>middleware({request:new Request('https://preview.test'+path,{headers:{Cookie:cookie,Accept:'text/html'}}),next:async()=>new Response('PRIVATE_ITINERARY')},(url,opts)=>api(new Request(url,opts)));
 const visibility=(slug,visibility,baseRevision,extra={})=>call('routes',{cookie:owner.cookie,body:{action:'visibility',slug,visibility,baseRevision,operationId:crypto.randomUUID(),confirm:true,...extra}});
 return {call,gate,visibility,request,store,data,owner:owner.cookie,reader:reader.cookie,removeAdmin:()=>{api=makeApi(store,{rateLimit:false,adminNames:[]});}};
}
test('legacy visibility closes catalogue, route history, static aliases, tools, export reads and weather to other accounts',async()=>{
 const f=await fixture();
 assert.equal((await f.visibility('iceland','private',0)).status,200);
 for(const scope of ['','?scope=public','?scope=managed']){
  const r=await f.call('routes'+scope,{cookie:f.reader});assert.equal(r.status,200);assert(!r.data.routes.some(t=>t.slug==='iceland'));assert.doesNotMatch(JSON.stringify(r.data),/The Fox Hostel/);
 }
 for(const path of ['routes/iceland','routes/iceland/history','routes/iceland/access']){
  assert.equal((await f.call(path,{cookie:f.reader})).status,404,path);
  assert.equal((await f.call(path,{cookie:f.owner})).status,200,path);
 }
 for(const path of ['/iceland','/iceland/','/iceland/index.html','/%69celand/index.html','/iceland//index.html','/iceland/index.html/','/iceland.html','/trip/?trip=iceland','/kit/?trip=iceland','/expenses/?trip=iceland','/memos/?trip=iceland']){
  const r=await f.gate(path,f.reader);assert.equal(r.status,404,path);assert.doesNotMatch(await r.text(),/PRIVATE_ITINERARY/);
  assert.equal((await f.gate(path,f.owner)).status,200,path);
 }
 const req=cookie=>new Request('https://preview.test/api/weather?trip=iceland&day=0&stop=0',{headers:{Cookie:cookie}});
 assert.equal((await authorizedEditedStop(f.store,req(f.reader))).status,404);
 assert((await authorizedEditedStop(f.store,req(f.owner))).stop);
 assert.equal((await f.call('routes/iceland',{cookie:f.reader,host:'travel.auspex-ai.cn'})).status,200,'preview changes cannot touch production');
 const managed=(await f.call('routes?scope=managed',{cookie:f.owner})).data.routes;assert.equal(managed.find(t=>t.slug==='iceland').visibility,'private');
 assert(!(await f.call('routes?scope=public',{cookie:f.owner})).data.routes.some(t=>t.slug==='iceland'));
 assert.equal((await f.visibility('iceland','public',1)).status,200);
 assert.equal((await f.call('routes/iceland',{cookie:f.reader})).status,200);
});
test('visibility requires real management permission, explicit confirmation, valid values and a current revision',async()=>{
 const f=await fixture();
 for(const extra of [{confirm:false},{visibility:'secret'}])assert.equal((await f.visibility('iceland','private',0,extra)).status,400);
 const forge=await f.call('routes',{cookie:f.reader,body:{action:'visibility',slug:'iceland',visibility:'private',confirm:true,baseRevision:0,operationId:'forged-permission',ownerId:'cola',canManage:true}});assert.equal(forge.status,403);
 const races=await Promise.all([f.visibility('iceland','private',0),f.visibility('brussels','private',0)]);assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
 assert.equal((await f.visibility('paris','private',0)).status,409);
 const privateRoute=(await f.call('routes',{cookie:f.owner})).data.routes.find(t=>t.visibility==='private');
 assert.equal((await f.call('routes',{cookie:f.reader,body:{action:'visibility',slug:privateRoute.slug,visibility:'public',confirm:true,baseRevision:1,operationId:'forged-publish'}})).status,403);
 const archive=await f.call('routes',{cookie:f.owner,body:{action:'archive',slug:privateRoute.slug,baseRevision:1,operationId:'archive-private'}});assert.equal(archive.status,200);assert.equal(archive.data.routes.find(t=>t.slug===privateRoute.slug).visibility,'private');
 assert.equal((await f.call('routes/'+privateRoute.slug,{cookie:f.reader})).status,404);
});
test('new manual routes default private and creators keep visibility and edit rights without global administration',async()=>{
 const f=await fixture();
 const created=await f.call('routes',{cookie:f.owner,body:{action:'create',baseRevision:0,operationId:'create-private-test',trip:{title:'私人路线哨兵',start:'2026-12-01',end:'2026-12-02',timezone:'Asia/Shanghai',travelMode:'walking'}}});
 assert.equal(created.status,200);const slug=created.data.createdSlug;assert.equal(created.data.routes.find(t=>t.slug===slug).visibility,'private');
 f.removeAdmin();assert.equal((await f.call('routes/'+slug,{cookie:f.reader})).status,404);
 const mine=await f.call('routes/'+slug,{cookie:f.owner});assert.equal(mine.status,200);assert.equal(mine.data.canEdit,true);
 assert.equal((await f.call('routes/'+slug,{cookie:f.owner,method:'PUT',body:{days:mine.data.days,baseRevision:0,operationId:'creator-edit-test'}})).status,200);
 const op='creator-publish-test';assert.equal((await f.visibility(slug,'public',1,{operationId:op})).status,200);
 const replay=await f.visibility(slug,'public',1,{operationId:op});assert.equal(replay.status,200);assert.equal(replay.data.revision,2);
 assert.equal((await f.call('routes/'+slug,{cookie:f.reader})).status,200);
 assert.equal((await f.visibility(slug,'private',2)).status,200);assert.equal((await f.call('routes/'+slug,{cookie:f.reader})).status,404);
});
test('generic built pages and export bundles never embed a potentially private route',async()=>{
 for(const path of ['index.html','kit/index.html','expenses/index.html','plan/index.html','trip/index.html','assets/itinerary-data.js']){
  const html=await read('dist/'+path);assert.doesNotMatch(html,/The Fox Hostel|Courtyard Brussels EU|Vestrahorn 蝙蝠山/,path);
 }
});
test('cached catalogues cannot restore revoked access or expose it offline',async()=>{
 const dom=new JSDOM('<body></body>',{url:'https://preview.test',runScripts:'outside-only'}),w=dom.window;
 try{w.AbortSignal=AbortSignal;w.localStorage.setItem('travel-route-catalog:v1',JSON.stringify({revision:1,routes:[{slug:'secret',title:'PRIVATE',days:[]}]}));w.localStorage.setItem('travel-route:v1:iceland','PRIVATE');w.fetch=async()=>Response.json({error:'no access'},{status:404});w.eval(await read('assets/catalog-data.js'));assert.equal(await w.travelCatalogReady,null);assert.equal(w.localStorage.length,0);await assert.rejects(w.TravelCatalog.load({required:true}));}finally{w.close();}
});
test('visibility dialog keeps the route unchanged on cancel and makes a confirmed authenticated update',async()=>{
 const dom=new JSDOM('<button data-route-visibility="iceland" data-visibility="private">设为私人</button>',{url:'https://preview.test',runScripts:'outside-only'}),w=dom.window;const wait=()=>new Promise(r=>setTimeout(r,0));
 try{w.AbortSignal=AbortSignal;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};let posts=0,event;
 w.fetch=async(url,o)=>{assert.equal(o.cache,'no-store');if(o.method==='POST'){posts++;const body=JSON.parse(o.body);assert.equal(body.confirm,true);assert.equal(body.baseRevision,4);assert.equal(body.visibility,'private');assert.equal(o.headers['X-Travel-Request'],'1');return Response.json({revision:5});}return Response.json({revision:4,routes:[{slug:'iceland',title:'测试路线',canManage:true,visibility:'public'}]});};
 w.addEventListener('travel-visibility-changed',e=>event=e.detail);w.eval(await read('assets/route-visibility.js'));
 w.document.querySelector('button').click();await wait();assert(w.document.querySelector('dialog').open);w.document.querySelector('[data-visibility-cancel]').click();assert.equal(posts,0);
 w.document.querySelector('button').click();await wait();w.document.querySelector('[data-visibility-confirm]').click();await wait();assert.equal(posts,1);assert.equal(event.slug,'iceland');assert.equal(w.document.querySelector('dialog').open,false);
 }finally{w.close();}
});

test('Faroe pages and complete guide honor route privacy, including aliases',async()=>{
 const f=await fixture();
 assert.equal((await f.call('routes/faroe',{cookie:f.reader})).status,200);
 assert.equal((await f.visibility('faroe','private',0)).status,200);
 for(const path of ['/faroe/','/faroe/index.html','/faroe/guide/','/faroe/guide/index.html','/%66aroe/guide/','/trip/?trip=faroe']){
  assert.equal((await f.gate(path,f.reader)).status,404,path);
  assert.equal((await f.gate(path,f.owner)).status,200,path);
 }
 assert.equal((await f.call('routes/faroe',{cookie:f.reader})).status,404);
});

test('late visibility reads cannot present a confirmation after cancellation or an account switch',async()=>{
 const dom=new JSDOM('<button data-route-visibility="iceland" data-visibility="private">设为私人</button>',{url:'https://preview.test',runScripts:'outside-only'});
 const w=dom.window;
 try{
  w.AbortSignal=AbortSignal;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let release;
  w.fetch=()=>new Promise(resolve=>release=resolve);
  w.eval(await read('assets/route-visibility.js'));
  for(const leave of ['cancel','switch']){
   w.document.querySelector('[data-route-visibility]').click();
   assert.equal(w.document.querySelector('dialog').open,true);
   assert.equal(w.document.querySelector('[data-visibility-confirm]').disabled,true);
   if(leave==='cancel')w.document.querySelector('[data-visibility-cancel]').click();
   else w.dispatchEvent(new w.Event('travel-account-switched'));
   release(Response.json({revision:2,routes:[{slug:'iceland',title:'旧账号的行程',visibility:'public',canManage:true}]}));
   await new Promise(resolve=>setTimeout(resolve,0));
   assert.equal(w.document.querySelector('dialog').open,false);
   assert.doesNotMatch(w.document.querySelector('dialog').textContent,/旧账号的行程/);
  }
 }finally{w.close();}
});
