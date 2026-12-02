import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {makeApi} from '../server/sync-api.mjs';
import {middleware} from '../middleware.js';
import {guestHtml} from '../server/guest-policy.mjs';
import {JSDOM} from 'jsdom';
const origin='https://travel.test',cookie='__Host-travel_guest=1';
const publicId='j-11111111-1111-4111-8111-111111111111',privateId='j-22222222-2222-4222-8222-222222222222';
function fixture(){
 const data=new Map(),writes=[];
 const store={get:async k=>structuredClone(data.get(k)||null),setJSON:async(k,v)=>{writes.push(k);data.set(k,structuredClone(v));},delete:async k=>data.delete(k),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})};
 const api=makeApi(store,{rateLimit:false,aiOptions:{fetchImpl:()=>{throw Error('Guest must never invoke AI');}}});
 const call=(path,{method='GET',body,auth=cookie}={})=>api(new Request(origin+'/api/cloud/'+path,{method,headers:{Cookie:auth,Origin:origin,'Content-Type':'application/json','X-Travel-Request':'1'},...(body?{body:JSON.stringify(body)}:{})}));
 const gate=(path,{method='GET',auth=cookie,html='<html><head></head><body>public page</body></html>'}={})=>middleware({request:new Request(origin+path,{method,headers:{Cookie:auth}}),next:async()=>path.startsWith('/api/cloud/')?api(new Request(origin+path,{method,headers:{Cookie:auth}})):new Response(html,{headers:{'Content-Type':'text/html'}})},(url,opts)=>api(new Request(url,opts)));
 data.set('route-catalog/v1/preview/000000000001.json',{revision:1,custom:[],archived:['brussels'],access:{paris:{visibility:'private'}}});
 const published={title:'Published trip',summary:'Public summary',days:[{city:'Torshavn',theme:'Published day',stops:[]}],start:'2027-06-05',timezone:'Atlantic/Faroe',travelMode:'driving'};
 for(const [id,visibility] of [[publicId,'public'],[privateId,'private']])data.set(`personal-journeys/v1/preview/${id}/000000000001.json`,{id,visibility,ownerId:'owner',revision:1,stage:'saved',updatedAt:'2026-11-04',published,brief:{prompt:'PRIVATE PROMPT'},outline:{title:'UNPUBLISHED TITLE'},days:[{theme:'UNPUBLISHED DAY'}]});
 return {data,writes,call,gate};
}
test('guest opt-in creates no account; public routes exclude private and archived content and revalidate each read',async()=>{
 const f=fixture();
 const enter=await f.call('guest',{auth:'',method:'POST',body:{}});assert.equal(enter.status,200);assert.match(enter.headers.get('set-cookie'),/__Host-travel_guest=1;.*HttpOnly; Secure/);assert.equal(f.writes.length,0);
 assert.deepEqual(await (await f.call('me')).json(),{user:null,guest:true});
 const catalog=await (await f.call('routes')).json();assert.deepEqual(catalog.routes.map(t=>t.slug),['iceland','faroe']);assert.equal(catalog.canEdit,false);
 for(const slug of ['iceland','faroe']){const r=await f.call('routes/'+slug);assert.equal(r.status,200);assert.equal((await r.json()).canEdit,false);}
 for(const slug of ['paris','brussels','unknown'])for(const suffix of ['', '/access'])assert.equal((await f.call('routes/'+slug+suffix)).status,404);
 f.data.get('route-catalog/v1/preview/000000000001.json').access.faroe={visibility:'private'};
 assert.equal((await f.call('routes/faroe')).status,404);assert.equal((await f.gate('/faroe/guide/')).status,404);
 const exit=await f.call('guest',{method:'POST',body:{exit:true}});assert.match(exit.headers.get('set-cookie'),/Max-Age=0/);
});
test('guest personal journey reads return only published snapshots, never drafts or private journeys',async()=>{
 const f=fixture(),list=await (await f.call('journeys?scope=public')).json();assert.equal(list.journeys.length,1);
 const r=await f.call('journeys/'+publicId);assert.equal(r.status,200);const text=await r.text();assert.doesNotMatch(text,/PRIVATE PROMPT|UNPUBLISHED/);assert.equal(JSON.parse(text).owned,false);
 assert.equal((await f.call('journeys/'+privateId)).status,404);
 f.data.get(`personal-journeys/v1/preview/${publicId}/000000000001.json`).visibility='private';
 assert.equal((await f.call('journeys/'+publicId)).status,404);assert.equal((await f.gate('/journey/?id='+publicId)).status,404);
});
test('guest API allowlist denies every mutation, AI, tools and history before any writes or provider calls',async()=>{
 const f=fixture();
 for(const path of ['journeys','journeys/status','journeys/'+publicId+'/weather?day=0','journeys/'+publicId+'/enrich','routes?scope=managed','routes/iceland/history','ai/status','admin/ai-settings','admin/users','vault','memos','shared','kit'])assert.equal((await f.call(path)).status,403,path);
 for(const method of ['POST','PUT'])for(const path of ['routes','routes/iceland','routes/iceland/ai/propose','routes/iceland/ai/apply','journeys','journeys/'+publicId+'/outline','journeys/'+publicId+'/publish','admin/ai-settings','memos','vault'])assert.equal((await f.call(path,{method,body:{}})).status,403,method+' '+path);
 assert.equal(f.writes.length,0);
});
test('edge gate restricts guest pages, aliases, scripts and API paths, and strips utility scripts from guest HTML',async()=>{
 const f=fixture();
 for(const path of ['/','/iceland/','/iceland/index.html','/faroe/guide/','/faroe/guide/index.html','/journey/?id='+publicId]){assert.equal((await f.gate(path)).status,303,path);assert.equal((await f.gate('/guest'+path)).status,200,path);}
 for(const path of ['/assets/trip.js?v=1','/assets/faroe/kallur.jpg'])assert.equal((await f.gate(path)).status,200,path);
 for(const path of ['/create/','/create/index.html','/journeys/','/expenses/','/expenses/demo/','/kit/','/memos/','/admin/','/plan/','/unknown','/trip/','/assets/itinerary-data.js','/assets/travel-ai.js','/api/weather?trip=iceland','/api/rates','/api/cloud/ai/status'])assert.equal((await f.gate(path)).status,403,path);
 for(const path of ['/paris/','/paris/index.html','/trip/?trip=paris'])assert.equal((await f.gate(path)).status,404,path);
 assert.equal((await f.gate('/iceland/',{method:'POST'})).status,403);
 const html=await readFile(new URL('../dist/guest/faroe/index.html',import.meta.url),'utf8'),r=await f.gate('/guest/faroe/',{html}),guest=await r.text();
 assert.match(guest,/<html data-guest-mode/);assert.match(guest,/window.TRAVEL_GUEST=true/);assert.match(guest,/src="\/assets\/trip.js/);assert.doesNotMatch(guest,/<script[^>]+src="\/assets\/(kit-sync|trip-live|travel-ai|route-editor|trip-export|itinerary-export|weather)\.js/);
 assert.doesNotMatch(guest,/id="(?:sharebtn|trip-share|trip-share-retry)"/);
 assert.match(r.headers.get('cache-control'),/private, no-store/);assert.match(r.headers.get('vary'),/Cookie/);
});
test('guest mode is not authentication: no-cookie requests stay locked and real login retains normal access',async()=>{
 const f=fixture();assert.equal((await f.call('routes',{auth:''})).status,401);assert.equal((await f.gate('/',{auth:''})).status,401);
 const registered=await f.call('register',{auth:'',method:'POST',body:{name:'guest_test',password:'test-password'}});assert.equal(registered.status,200);
 const auth=registered.headers.get('set-cookie').split(';')[0]+'; '+cookie;
 assert.equal((await (await f.call('me',{auth})).json()).guest,false);
 assert.equal((await f.gate('/expenses/',{auth})).status,200);
});
test('guest browser gate shows guest identity without unlocking tools, and published AI journey does not query AI status',async()=>{
 const source=await readFile(new URL('../assets/session-gate.js',import.meta.url),'utf8');
 const dom=new JSDOM(guestHtml('<html><head></head><body><div class="home-intro"><h1>Old</h1></div><p class="home-lead"></p></body></html>'),{url:origin+'/',runScripts:'outside-only'});
 const w=dom.window;w.TRAVEL_GUEST=true;w.AbortSignal=AbortSignal;w.fetch=async()=>Response.json({user:null,guest:true});w.setInterval=()=>0;w.eval(source);w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 await new Promise(r=>setTimeout(r,20));assert.equal(w.document.querySelector('[data-site-account]').textContent,'登录账号');assert.match(w.document.querySelector('.site-account-bar').textContent,/访客模式 · 只读/);assert(!w.document.documentElement.hasAttribute('data-session-pending'));dom.window.close();
 const studio=await readFile(new URL('../assets/journey-studio.js',import.meta.url),'utf8');
 const page=new JSDOM('<main id="studio"></main><p id="studio-status"></p><dialog id="publish-dialog"><p id="publish-description"></p></dialog>',{url:origin+'/guest/journey/?id='+publicId,runScripts:'outside-only'});
 const browser=page.window,f=fixture(),calls=[];browser.TRAVEL_GUEST=true;browser.AbortSignal=AbortSignal;browser.matchMedia=()=>({matches:false});
 browser.fetch=async url=>{calls.push(url);return f.call(url.replace('/api/cloud/',''));};
 browser.eval(await readFile(new URL('../assets/journey-experience.js',import.meta.url),'utf8'));browser.eval(studio);
 await new Promise(r=>setTimeout(r,30));assert.match(browser.document.querySelector('#studio').textContent,/Published trip/);assert(!calls.some(url=>/status|weather|enrich|outline/.test(url)));assert.equal(browser.document.querySelector('[data-edit-day]'),null);page.window.close();
});
