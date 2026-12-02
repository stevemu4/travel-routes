import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {JSDOM} from 'jsdom';
const js=await readFile(new URL('../assets/journey-experience.js',import.meta.url),'utf8');
const pause=()=>new Promise(r=>setTimeout(r,10));
const state={id:'test',owned:true,title:'英国测试',visibility:'private',stage:'ready',start:'2027-02-10',dayCount:2,days:[{city:'伦敦',theme:'第一天',stayArea:'市中心',stops:[{id:'a',name:'A',query:'A London UK',note:'安排行程',place:{lat:51,lon:0,label:'A'}},{id:'b',name:'B',query:'B London UK',note:'未定位',place:null},{id:'c',name:'C',query:'C London UK',note:'安排行程',place:{lat:51.2,lon:0,label:'C'}}]},{city:'爱丁堡',theme:'第二天',stayArea:'老城',stops:[{id:'d',name:'D',query:'D Edinburgh UK',place:{lat:55,lon:1,label:'D'}},{id:'e',name:'E',query:'E Edinburgh UK',place:{lat:55.1,lon:1,label:'E'}}]}]};
function setup(s=state){const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://travel.test'}),w=dom.window,lines=[],markers=[];w.matchMedia=()=>({matches:false});w.requestAnimationFrame=f=>f();w.L={map:()=>({remove(){},fitBounds(){},setView(){},panTo(){},getCenter:()=>[51,0],getZoom:()=>8,invalidateSize(){}}),layerGroup:()=>({addTo(){return this;},clearLayers(){lines.length=0;markers.length=0;}}),latLngBounds:x=>x,polyline:points=>{lines.push(points);return {addTo(){}};},circleMarker:ll=>{const m={addTo(){return this;},bindPopup(){return this;},on(_,f){this.click=f;return this;},getLatLng:()=>ll,openPopup(){},setRadius(){}};markers.push(m);return m;}};w.attachTravelBasemap=()=>{};w.eval(js);const root=w.document.querySelector('main');root.innerHTML=w.TravelJourneyExperience.markup(s,{badge:()=>'',dateLabel:()=>'',steps:()=>''});const controller=w.TravelJourneyExperience.mount(root,s,{fetchWeather:async()=>({unavailable:true})});return {dom,w,root,controller,lines,markers};}
test('day selection filters cards and map, and route lines do not bridge an unlocated stop',()=>{const t=setup();try{assert.equal(t.lines.length,1);t.root.querySelector('.journey-days [data-view-day="0"]').click();assert.equal(t.lines.length,0);assert.equal(t.root.querySelector('[data-day-card="1"]').hidden,true);t.root.querySelector('.journey-days [data-view-day="1"]').click();assert.equal(t.lines.length,1);assert.equal(t.markers.length,2);t.markers[0].click();assert.equal(t.root.querySelector('[data-stop="d"]').classList.contains('is-selected'),true);assert.match(t.root.querySelector('.journey-days').textContent,/周三/);}finally{t.controller.destroy();t.dom.window.close();}});
test('read-only viewers get no editing or matching actions, and no instruction to click an owner-only button',()=>{const t=setup({...state,id:'public',owned:false,stage:'saved',days:state.days.map(d=>({...d,stops:d.stops.map(x=>({...x,place:null}))}))});try{assert.equal(t.root.querySelector('[data-match-all]'),null);assert.equal(t.root.querySelector('[data-locate]'),null);assert.equal(t.root.querySelector('[data-edit-day]'),null);assert.match(t.root.querySelector('[data-map-count]').textContent,/创建者确认/);}finally{t.controller.destroy();t.dom.window.close();}});
test('an unavailable weather service yields an explicit retry, not false weather',async()=>{const t=setup();try{await pause();assert.match(t.root.querySelector('.journey-weather').textContent,/暂时无法更新/);assert.ok(t.root.querySelector('[data-retry-weather]'));}finally{t.controller.destroy();t.dom.window.close();}});
test('matching pauses before editing, waits for the in-flight revision, and never replaces the open editor',async()=>{
 const html='<main id="studio"></main><p id="studio-status"></p><dialog id="publish-dialog"><p id="publish-description"></p></dialog>';
 const dom=new JSDOM(html,{url:'https://travel.test/journey/?id=test',runScripts:'outside-only'}),w=dom.window;w.matchMedia=()=>({matches:false});w.AbortSignal=AbortSignal;let release,called=false;
 let s={...structuredClone(state),stage:'saved',revision:1,brief:{prompt:'英国',dayCount:2,start:'2027-02-10'},outline:{title:'英国'},owned:true};
 w.fetch=async(url,o)=>{if(url.endsWith('/me'))return Response.json({user:{id:'owner'}});if(url.endsWith('/status'))return Response.json({available:true});if(url.includes('/weather'))return Response.json({unavailable:true});if(url.endsWith('/enrich')){called=true;await new Promise(r=>release=r);s.revision++;s.days[0].stops[1].place={lat:51.1,lon:0,label:'B'};}return Response.json(s);};
 try{w.eval(js);w.eval(await readFile(new URL('../assets/journey-studio.js',import.meta.url),'utf8'));await pause();w.document.querySelector('[data-match-all]').click();await pause();assert.equal(called,true);w.document.querySelector('[data-edit-day="0"]').click();await pause();assert.equal(w.document.querySelector('[data-edit-form]'),null);release();await new Promise(r=>setTimeout(r,1200));assert.ok(w.document.querySelector('[data-edit-form="0"]'));assert.equal(w.document.querySelector('[data-edit-form] input').disabled,false);assert.equal(w.document.querySelector('[data-stop-matching]'),null);}finally{w.close();}
});

async function openStudio(snapshot,handle){
 const dom=new JSDOM('<main id="studio"></main><p id="studio-status"></p>',{url:'https://travel.test/journey/?id=test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;
 w.matchMedia=()=>({matches:false});w.AbortSignal=AbortSignal;
 w.fetch=async(url,o)=>{
  if(url.endsWith('/me'))return Response.json({user:{id:'owner'}});
  if(url.includes('/weather'))return Response.json({unavailable:true});
  return (await handle(url,o))||Response.json(snapshot);
 };
 w.eval(js);w.eval(await readFile(new URL('../assets/journey-studio.js',import.meta.url),'utf8'));await pause();
 return {w,$:selector=>w.document.querySelector(selector)};
}
test('lookups may be replaced or closed while in flight; late responses never reopen either list',async()=>{
 const pending=new Map();
 const {w,$}=await openStudio(state,async(url,o)=>{
  if(!url.endsWith('/locate'))return;
  const {stopId}=JSON.parse(o.body);
  return new Promise(resolve=>pending.set(stopId,{resolve,signal:o.signal}));
 });
 try{
  $('[data-locate=a]').click();await pause();
  $('[data-locate=c]').click();await pause();
  assert.equal(pending.get('a').signal.aborted,true);
  const items=id=>Response.json({items:[{id,label:id,description:id,lat:50,lon:1}]});
  pending.get('c').resolve(items('current'));await pause();
  pending.get('a').resolve(items('late'));await pause();
  assert.equal($('[data-place=late]'),null);assert.ok($('[data-place=current]'));
  $('[data-locate=c]').click();assert.equal($('[data-place=current]'),null);
  $('[data-locate=b]').click();await pause();$('[data-locate=b]').click();
  pending.get('b').resolve(items('closed'));await pause();
  assert.equal($('[data-place=closed]'),null);
 }finally{w.close();}
});
test('failed edits retain the form, text and original revision; a conflicting update requires an explicit reload',async()=>{
 const saved={...state,stage:'saved',revision:1};
 let writes=0,revised=false;
 const {w,$}=await openStudio(saved,async(url,o)=>{
  if(url.endsWith('/edit-day')){
   writes++;assert.equal(JSON.parse(o.body).baseRevision,1);revised=true;
   return Response.json({error:'另一页面修改了行程'},{status:409});
  }
  if(revised)return Response.json({...saved,revision:2});
 });
 try{
  $('[data-edit-day="0"]').click();await pause();
  const form=$('[data-edit-form]'),input=form.querySelector('input');input.value='我自己的修改';
  input.dispatchEvent(new w.Event('input',{bubbles:true}));
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await pause();
  assert.equal(writes,1);assert.equal($('[data-edit-form]'),form);assert.equal(input.value,'我自己的修改');
  assert.equal(input.disabled,false);assert.equal($('#studio-status button').textContent,'载入已保存版本');
 }finally{w.close();}
});
test('read-only access checks retain the reading position for unchanged and unpublished edits and remove revoked content',async()=>{
 const publicView={...state,stage:'saved',owned:false,visibility:'public',revision:1};
 let revision=1,revoked=false;
 const {w,$}=await openStudio(publicView,async()=>revoked?Response.json({error:'revoked'},{status:404}):Response.json({...publicView,revision}));
 try{
  $('.journey-days [data-view-day="1"]').click();
  const first=$('[data-day-card="1"]');$('.experience-scroll').scrollTop=123;
  for(const next of [1,2]){
   revision=next;w.document.dispatchEvent(new w.Event('visibilitychange'));await pause();
   assert.equal($('[data-day-card="1"]'),first);assert.equal($('.experience-scroll').scrollTop,123);
  }
  revoked=true;w.document.dispatchEvent(new w.Event('visibilitychange'));await pause();
  assert.equal($('[data-day-card]'),null);assert.match($('#studio').textContent,/不再公开/);
 }finally{w.close();}
});
