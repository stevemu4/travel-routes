import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApi} from '../server/sync-api.mjs';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import exporter from '../assets/itinerary-export.js';
async function fixture(){
 const data=new Map(),store={get:async k=>structuredClone(data.get(k)||null),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},delete:async k=>data.delete(k)};
 let api=makeApi(store,{rateLimit:false});
 const call=async(path,{method='GET',body,cookie='',origin='https://preview.test',host='preview.test'}={})=>{const r=await api(new Request('https://'+host+'/api/cloud/'+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','X-Travel-Request':'1'},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],cache:r.headers.get('cache-control')};};
 const owner=await call('register',{method:'POST',body:{name:'cola',password:'test-password'}}),member=await call('register',{method:'POST',body:{name:'friend',password:'test-password'}});
 api=makeApi(store,{rateLimit:false,adminNames:['cola']});
 return {store,data,call,owner:owner.cookie,member:member.cookie};
}

const trip={title:'京都五日慢游',start:'2026-11-01',end:'2026-11-05',timezone:'Asia/Tokyo',summary:'逛老街，喝咖啡',travelMode:'transit'};
const create={action:'create',baseRevision:0,operationId:'create-test-trip',trip};
test('whole-trip catalogue enforces owner, origin, scope and input boundaries',async()=>{
 const f=await fixture();
 assert.equal((await f.call('routes',{method:'POST',body:create})).status,401);
 assert.equal((await f.call('routes',{method:'POST',cookie:f.member,body:create})).status,403);
 assert.equal((await f.call('routes',{method:'POST',cookie:f.owner,origin:'https://evil.test',body:create})).status,403);
 for(const patch of [{start:'2026-02-30'},{end:'2026-10-01'},{end:'2027-01-01'},{timezone:'wrong'},{title:''},{travelMode:'fly'}])assert.equal((await f.call('routes',{method:'POST',cookie:f.owner,body:{...create,trip:{...trip,...patch}}})).status,400);
 const added=await f.call('routes',{method:'POST',cookie:f.owner,body:{...create,trip:{...trip,booking:'PRIVATE',actor:'PRIVATE'}}});
 assert.equal(added.status,200);assert.equal(added.data.routes.length,5);assert.doesNotMatch(JSON.stringify(added.data),/PRIVATE|operationId|actor|booking/);
 assert.equal((await f.call('routes',{host:'travel.auspex-ai.cn',cookie:f.member})).data.routes.length,4);
 const again=await f.call('routes',{method:'POST',cookie:f.owner,body:create});assert.equal(again.data.createdSlug,added.data.createdSlug);assert.equal(again.data.revision,1);
});
test('new journeys support day edits, archive, restore and preserve all related data',async()=>{
 const f=await fixture(),created=(await f.call('routes',{method:'POST',cookie:f.owner,body:create})).data,slug=created.createdSlug;
 assert.equal((await f.call('routes/'+slug,{cookie:f.member})).status,404);
 const loaded=await f.call('routes/'+slug,{cookie:f.owner});assert.equal(loaded.status,200);assert.equal(loaded.data.route.title,trip.title);assert.equal(loaded.data.days.length,5);assert.equal(loaded.data.days[0].s.length,0);
 const days=loaded.data.days;days[0].s.push({id:'stop-hotel-test',n:'Test hotel',ll:null,x:'',bed:true});
 const saved=await f.call('routes/'+slug,{method:'PUT',cookie:f.owner,body:{baseRevision:0,operationId:'save-custom-day',days}});assert.equal(saved.status,200);
 f.data.set('private-keep',{secret:'PRIVATE'});
 let catalog=(await f.call('routes',{method:'POST',cookie:f.owner,body:{action:'archive',slug,baseRevision:1,operationId:'archive-new-trip'}})).data;
 assert.equal(catalog.routes.find(t=>t.slug===slug).archived,true);assert.equal((await f.call('routes/'+slug,{cookie:f.owner})).data.days[0].s[0].n,'Test hotel');assert.deepEqual(f.data.get('private-keep'),{secret:'PRIVATE'});
 catalog=(await f.call('routes',{method:'POST',cookie:f.owner,body:{action:'restore',slug,baseRevision:2,operationId:'restore-new-trip'}})).data;
 assert.equal(catalog.routes.find(t=>t.slug===slug).archived,false);assert.equal(catalog.routes.find(t=>t.slug===slug).days[0].s[0].n,'Test hotel');
 assert(exporter.create([catalog.routes.find(t=>t.slug===slug)]).bytes.length>100);
});
test('catalogue concurrent writes do not lose trips and all archived is a valid empty homepage',async()=>{
 const f=await fixture();
 const race=await Promise.all([f.call('routes',{method:'POST',cookie:f.owner,body:create}),f.call('routes',{method:'POST',cookie:f.owner,body:{...create,operationId:'other-create-trip'}})]);
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 let data=(await f.call('routes',{cookie:f.owner})).data;
 for(const route of data.routes)data=(await f.call('routes',{method:'POST',cookie:f.owner,body:{action:'archive',slug:route.slug,baseRevision:data.revision,operationId:'archive-'+route.slug}})).data;
 assert.equal(data.routes.filter(t=>!t.archived).length,0);assert.equal(data.routes.length,5);
});
test('new trip shell hydrates empty days, supports editing and export without using Iceland placeholders',async()=>{
 const f=await fixture(),created=(await f.call('routes',{method:'POST',cookie:f.owner,body:create})).data,slug=created.createdSlug;
 const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
 const dom=new JSDOM(await read('dist/trip/index.html'),{url:'https://preview.test/trip/?trip='+slug+'#day=1',runScripts:'outside-only'}),w=dom.window;
 try{
  for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  w.fetch=async url=>{const result=await f.call(String(url).replace('/api/cloud/',''),{cookie:f.owner});return Response.json(result.data,{status:result.status});};
  w.AbortSignal=AbortSignal;w.TextEncoder=TextEncoder;w.matchMedia=()=>({matches:true,addEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
  for(const file of ['catalog-data','route-data','trip','trip-time','trip-live','weather','route-editor','itinerary-export','trip-export'])w.eval(await read('assets/'+file+'.js'));
  await w.travelRouteReady;await new Promise(r=>setTimeout(r,20));
  assert.equal(w.TRIP.slug,slug);assert.equal(w.document.querySelector('.trip-heading h1').textContent,trip.title);assert.equal(w.document.querySelectorAll('[data-edit-day]').length,5);assert.equal(w.document.querySelector('#trip-export-routes input:checked').value,slug);assert.equal(w.document.querySelector('#day-timeline').hidden,true);
  w.document.querySelector('[data-edit-day="0"]').click();await new Promise(r=>setTimeout(r,10));w.document.querySelector('[data-action=add]').click();assert.equal(w.document.querySelectorAll('.re-stop').length,1);
 }finally{w.close();}
});
test('homepage keeps a failed-create draft and offers an explicit refresh on conflict',async()=>{
 const f=await fixture(),state=(await f.call('routes',{cookie:f.owner})).data;
 const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
 const dom=new JSDOM(await read('dist/index.html'),{url:'https://preview.test/',runScripts:'outside-only'}),w=dom.window;
 try{
  w.TravelCatalog={load:async()=>state,href:t=>'/'+t.slug+'/'};w.travelCatalogReady=Promise.resolve(state);w.AbortSignal=AbortSignal;
  let outgoing;w.fetch=async(url,options)=>{outgoing=JSON.parse(options.body);return Response.json({error:'列表已更新'},{status:409});};
  w.eval(await read('assets/route-catalog.js'));const tick=()=>new Promise(r=>setTimeout(r,10));await tick();
  const $=s=>w.document.querySelector(s);$('#edit-trips').click();await tick();$('[data-add]').click();
  for(const [name,value] of Object.entries({title:'保留这份草稿',start:'2026-11-01',end:'2026-11-03'})){$(`[name=${name}]`).value=value;$(`[name=${name}]`).dispatchEvent(new w.Event('input',{bubbles:true}));}
  $('#catalog-create').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.equal(outgoing.trip.title,'保留这份草稿');assert.equal($('[name=title]').value,'保留这份草稿');assert.equal($('[name=title]').disabled,false);assert($('#catalog-reload'));
  const createId=outgoing.operationId;$('[data-archive]').click();$('[data-confirm-archive]').click();await tick();assert.notEqual(outgoing.operationId,createId,'a different action must not replay a failed creation');
  $('#catalog-reload').click();await tick();assert.equal($('[name=title]').value,'保留这份草稿');
 }finally{w.close();}
});
