import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApi} from '../server/sync-api.mjs';
import {editedStop,publicRoute} from '../server/route-edits.mjs';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {makeWeatherApi} from '../server/weather-api.mjs';
const root=new URL('../',import.meta.url),read=p=>readFile(new URL(p,root),'utf8');
async function fixture(){
 const data=new Map(),store={get:async k=>structuredClone(data.get(k)||null),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},delete:async k=>data.delete(k)};
 let api=makeApi(store,{rateLimit:false});
 const call=async(path,{method='GET',body,cookie='',origin='https://preview.test',host='preview.test'}={})=>{const r=await api(new Request('https://'+host+'/api/cloud/'+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','X-Travel-Request':'1'},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],cache:r.headers.get('cache-control')};};
 const owner=await call('register',{method:'POST',body:{name:'cola',password:'test-password'}}),member=await call('register',{method:'POST',body:{name:'friend',password:'test-password'}});
 api=makeApi(store,{rateLimit:false,adminNames:['cola']});
 return {store,data,call,owner:owner.cookie,member:member.cookie};
}
test('logged-in members can read routes, only the configured owner can edit; preview is isolated from production',async()=>{
 const f=await fixture(),base=await f.call('routes/iceland',{cookie:f.member});assert.equal(base.status,200);assert.equal(base.data.canEdit,false);assert.match(base.cache,/no-store/);
 const input={baseRevision:0,operationId:'operation-0001',days:base.data.days};input.days[0].s[1].n='Replacement Hotel';input.days[0].s[1].address='New street';input.days[0].s[1].confirmation='PRIVATE';
 assert.equal((await f.call('routes/iceland',{method:'PUT',body:input})).status,401);
 assert.equal((await f.call('routes/iceland',{method:'PUT',body:input,cookie:f.member})).status,403);
 assert.equal((await f.call('routes/iceland',{method:'PUT',body:input,cookie:f.owner,origin:'https://evil.test'})).status,403);
 const saved=await f.call('routes/iceland',{method:'PUT',body:input,cookie:f.owner});assert.equal(saved.status,200);assert.equal(saved.data.revision,1);
 const stop=saved.data.days[0].s[1];assert.equal(stop.n,'Replacement Hotel');assert.equal(stop.ll,null);assert.equal(stop.drive,undefined);assert.equal(stop.image,undefined);assert.notEqual(stop.id,base.data.days[0].s[1].id,'new location must not inherit old private stay notes or visit markers');assert.doesNotMatch(JSON.stringify(saved.data),/PRIVATE|confirmation|actor|operationId/);
 assert.equal((await f.call('routes/iceland',{cookie:f.member})).data.days[0].s[1].n,'Replacement Hotel');
 const production=await f.call('routes/iceland',{host:'travel.auspex-ai.cn',cookie:f.member});assert.equal(production.data.revision,0);assert.notEqual(production.data.days[0].s[1].n,'Replacement Hotel');
 assert.equal((await f.call('routes/iceland/history',{cookie:f.member})).status,403);
});
test('route writes preserve all revisions, are idempotent, reject races and can restore the original',async()=>{
 const f=await fixture(),base=(await f.call('routes/brussels',{cookie:f.member})).data;
 const days=structuredClone(base.days);days[1].t='New day';
 const input={baseRevision:0,operationId:'operation-race',days};
 const results=await Promise.all([f.call('routes/brussels',{method:'PUT',cookie:f.owner,body:input}),f.call('routes/brussels',{method:'PUT',cookie:f.owner,body:{...input,operationId:'operation-other'}})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const winner=results[0].status===200?'operation-race':'operation-other';assert.equal((await f.call('routes/brussels',{method:'PUT',cookie:f.owner,body:{...input,operationId:winner}})).data.revision,1);
 const restored=await f.call('routes/brussels',{method:'POST',cookie:f.owner,body:{baseRevision:1,operationId:'restore-original',restoreRevision:0}});assert.equal(restored.data.revision,2);assert.deepEqual(restored.data.days,base.days);
 const history=await f.call('routes/brussels/history',{cookie:f.owner});assert.equal(history.data.versions.length,2);assert.equal(history.data.versions[1].days[1].t,'New day');
});
test('route validation rejects invalid locations, empty days, unsafe links and timing; reorder invalidates affected legs',async()=>{
 const f=await fixture(),days=(await f.call('routes/iceland',{cookie:f.member})).data.days;
 for(const change of [d=>d[0].s=[],d=>d[0].s[0].ll=[100,20],d=>d[0].s[0].mapUrl='javascript:alert(1)',d=>d[0].s[0].stay=-1,d=>d[0].s[1].id=d[0].s[0].id,d=>d[0].t='']){
   const draft=structuredClone(days);change(draft);assert.equal((await f.call('routes/iceland',{method:'PUT',cookie:f.owner,body:{baseRevision:0,operationId:'invalid-data-test',days:draft}})).status,400);
 }
 const draft=structuredClone(days);[draft[2].s[1],draft[2].s[2]]=[draft[2].s[2],draft[2].s[1]];
 const save=await f.call('routes/iceland',{method:'PUT',cookie:f.owner,body:{baseRevision:0,operationId:'reorder-places',days:draft}});assert.equal(save.status,200);for(const i of [1,2,3])assert.equal(save.data.days[2].s[i].drive,undefined);
 assert.equal(save.data.days[2].s[1].id,days[2].s[2].id);
});
test('weather resolves the current saved location and rejects requests for an older route revision',async()=>{
 const f=await fixture(),days=(await f.call('routes/iceland',{cookie:f.member})).data.days;days[0].s[1].ll=[64.5,-20.5];days[0].s[1].n='New hotel';
 await f.call('routes/iceland',{method:'PUT',cookie:f.owner,body:{baseRevision:0,operationId:'new-hotel-location',days}});
 const request=r=>new Request('https://preview.test/api/weather?trip=iceland&day=0&stop=1&revision='+r);
 assert.deepEqual((await editedStop(f.store,request(1))).stop.ll,[64.5,-20.5]);assert.equal((await editedStop(f.store,request(0))).status,409);
 let calls=0;const weather=makeWeatherApi({resolveStop:req=>editedStop(f.store,req),fetchImpl:async()=>{calls++;throw new Error('provider');}});assert.equal((await weather(request(0))).status,409);assert.equal(calls,0);
});
test('runtime hydration updates route, map inputs and exports; offline cannot reuse previously authorized data',async()=>{
 const html=await read('dist/iceland/index.html'),dom=new JSDOM(html,{url:'https://preview.test/iceland/#day=1',runScripts:'outside-only'}),w=dom.window;
 try{
  for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  const days=structuredClone(w.TRIP.days);days[0].s[1]={id:'stop-custom',n:'Edited stay',ll:null,x:'new notes',bed:true};
  w.AbortSignal=AbortSignal;w.fetch=async()=>Response.json({revision:2,canEdit:true,days});w.matchMedia=()=>({matches:true,addEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
  for(const file of ['route-data','trip','trip-time','trip-live','route-editor'])w.eval(await read('assets/'+file+'.js'));
  await w.travelRouteReady;await new Promise(r=>setTimeout(r,20));assert.equal(w.TRIP.days[0].s[1].n,'Edited stay');assert.equal(w.travelTrip.allStops[1].n,'Edited stay');assert.match(w.document.querySelector('#daylist').textContent,/Edited stay/);assert.match(w.document.querySelector('#day-timeline').textContent,/路程待确认/);assert.equal(w.document.querySelectorAll('[data-edit-day]').length,7);
  assert.equal(w.document.querySelector('.stop-tools[data-tools-stop="1"] a').href,'https://www.google.com/maps/search/?api=1&query=Edited%20stay');
  const stored=w.localStorage.getItem('travel-route:v1:iceland');assert.equal(stored,null);
  Object.defineProperty(w.navigator,'onLine',{value:false});const cached=await w.TravelRoutes.load('iceland');assert.equal(cached.days,undefined);assert.equal(cached.denied,true);assert.equal(cached.canEdit,false);await assert.rejects(w.TravelRoutes.load('iceland',{required:true}));
 }finally{w.close();}
});


test('explicitly reconfirmed travel time can be saved with a new location, without persisting editor-only flags',async()=>{
 const f=await fixture(),days=(await f.call('routes/iceland',{cookie:f.member})).data.days;
 days[0].s[1]={...days[0].s[1],n:'Another hotel',ll:[64.1,-21.8],drive:65,driveConfirmed:true};
 const saved=await f.call('routes/iceland',{method:'PUT',cookie:f.owner,body:{baseRevision:0,operationId:'reconfirmed-leg',days}});
 assert.equal(saved.status,200);assert.equal(saved.data.days[0].s[1].drive,65);assert.equal(saved.data.days[0].s[1].driveConfirmed,undefined);
});

test('inline editor keeps failed-save drafts and checks location, order and explicit travel time in the outgoing payload',async()=>{
 const dom=new JSDOM(await read('dist/iceland/index.html'),{url:'https://preview.test/iceland/#day=1',runScripts:'outside-only'}),w=dom.window;
 try{
  for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  const state={revision:0,days:w.TRIP.days,canEdit:true,online:true};w.TravelRoutes={state:()=>state,load:async()=>state};
  w.matchMedia=()=>({matches:true,addEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};w.AbortSignal=AbortSignal;
  let outgoing;w.fetch=async(url,options)=>{outgoing=JSON.parse(options.body);return Response.json({error:'changed elsewhere'},{status:409});};
  for(const file of ['trip','route-editor'])w.eval(await read('assets/'+file+'.js'));
  const $=s=>w.document.querySelector(s),tick=()=>new Promise(r=>setTimeout(r,10));
  $('[data-edit-day="0"]').click();await tick();
  const hotel=$('.route-editor:not([hidden]) .re-stop:last-child');hotel.querySelector('[data-action=expand]').click();
  const enter=(field,value)=>{const el=hotel.querySelector('[data-field='+field+']');el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));};
  enter('n','New Hotel');enter('mapUrl','https://www.google.com/maps/search/?api=1&query=64.2,-21.9');enter('drive','65');
  $('[data-action=save]').click();await tick();
  assert.equal(outgoing.days[0].s[1].n,'New Hotel');assert.deepEqual(outgoing.days[0].s[1].ll,[64.2,-21.9]);assert.equal(outgoing.days[0].s[1].driveConfirmed,true);
  assert.match($('.re-status').textContent,/changed elsewhere/);assert.equal(hotel.querySelector('[data-field=n]').value,'New Hotel');assert($('[data-action=reload]'));
  $('[data-action=add]').click();assert.equal($('.route-editor:not([hidden])').querySelectorAll('.re-stop').length,3);
  $('[data-action=cancel]').click();assert($('[data-action=discard]'));$('[data-action=discard]').click();assert($('.route-editor').hidden);
 }finally{w.close();}
});
