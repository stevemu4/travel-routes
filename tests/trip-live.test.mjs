import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const root=new URL('../',import.meta.url);
const read=path=>readFile(new URL(path,root),'utf8');
const wait=(ms=5)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check){for(let n=0;n<800;n++){if(check())return;await wait();}assert(check(),'Timed out');}
// The page runs without Leaflet here: the itinerary must work when the map cannot load.
async function page(path,{online=true,api=null,storage=null}={}){
  const slug=path.split('/')[1];
  const dom=new JSDOM(await read(`dist/${slug}/index.html`),{url:'https://travel.test'+path,runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;
  w.matchMedia=()=>({matches:true,addEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
  Object.defineProperty(w.navigator,'onLine',{get:()=>online,configurable:true});
  w.AbortSignal=AbortSignal;w.AbortController=AbortController;
  const calls=[];
  w.fetch=async(url,options={})=>{calls.push([options.method||'GET',String(url)]);if(!api)throw new TypeError('offline');return api(String(url),options);};
  if(storage)for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
  for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  for(const file of ['trip-time','kit-core','kit-sync','trip','trip-live'])w.eval(await read(`assets/${file}.js`));
  await wait(20);
  return {dom,w,calls,$:selector=>w.document.querySelector(selector),$$:selector=>[...w.document.querySelectorAll(selector)]};
}

test('during the trip an unqualified link opens on today with the next stop, daylight and navigation',async()=>{
  const {dom,w,$,$$}=await page('/iceland/?today=2026-10-04');
  try{
    assert.equal(w.travelTrip.currentDay,2);assert.equal($('#itinerary-title').textContent,'第 3 天的安排');
    assert.equal($$('.daychip')[2].classList.contains('is-today'),true);assert.match($$('.daychip')[2].textContent,/今天/);
    const card=$('#today-card');assert.equal(card.hidden,false);
    assert.match(card.textContent,/今天 · 第 3 天/);assert.match(card.textContent,/日出 07:\d\d · 日落 18:\d\d/);assert.match(card.textContent,/下一站\s*塞里雅兰瀑布/);assert.match(card.textContent,/今晚住 The Fox Hostel/);
    const links=$$('.stop-tools');assert.equal(links.length,31);
    const first=w.document.querySelector('[data-tools-day="2"][data-tools-stop="0"] a');
    assert.equal(first.href,'https://www.google.com/maps/dir/?api=1&destination=63.6156,-19.9886&travelmode=driving');assert.equal(first.rel,'noreferrer');
    assert.equal($('#live-links'),null);assert.match($('#condition-links').innerHTML,/umferdin\.is/);assert.match($('#condition-links').innerHTML,/safetravel\.is/);assert.match($('#journey-nav').innerHTML,/\/kit\/\?trip=iceland/);
    // "全部" stays reachable and survives a reload through the URL.
    $('#overviewchip').click();assert.equal(w.travelTrip.currentDay,-1);assert.match(w.location.hash,/all=1/);assert.equal($('#day-timeline').hidden,true);
  }finally{dom.window.close();}
});

test('before departure the page counts down, and explicit day links still win over today',async()=>{
  const before=await page('/iceland/?today=2026-09-20');
  try{
    assert.equal(before.w.travelTrip.currentDay,0);
    assert.match(before.$('#today-card').textContent,/还有 12 天出发/);
    assert.match(before.$('#today-card').textContent,/添加行前清单/);
    assert.doesNotMatch(before.$('#today-card').textContent,/已完成/,'an empty list is not a completed list');
    assert.equal(before.$('#trip-aurora').hidden,false);
    before.$('#overviewchip').click();
    assert.equal(before.w.travelTrip.currentDay,-1);
    assert.match(before.w.location.hash,/all=1/);
  }finally{before.dom.window.close();}
  const overview=await page('/iceland/?today=2026-09-20#all=1');
  try{assert.equal(overview.w.travelTrip.currentDay,-1);}finally{overview.dom.window.close();}
  const linked=await page('/iceland/?today=2026-10-04#day=6&view=list');
  try{assert.equal(linked.w.travelTrip.currentDay,5);}finally{linked.dom.window.close();}
  const after=await page('/iceland/?today=2026-11-01');
  try{assert.equal(after.$('#today-card').hidden,true);}finally{after.dom.window.close();}
});

test('countdown distinguishes unfinished tasks from a completed nonempty checklist',async()=>{
  for(const done of [false,true]){
    const kit={schema:1,checklist:[{id:'check-1',text:'确认预订',kind:'task',owner:'',due:'',done,updatedAt:10}],pack:[],contacts:[],visits:[]};
    const s=await page('/iceland/?today=2026-09-20',{online:false,storage:{'travel-kit:v1:iceland:guest':JSON.stringify({kit,revision:0,groupId:null})}});
    try{assert.match(s.$('#today-card').textContent,done?/行前清单已完成/:/行前清单还有 1 项/);}finally{s.dom.window.close();}
  }
});

test('the timeline recalculates when stops are skipped or departure moves, and remembers it on this device',async()=>{
  const {dom,w,$,$$}=await page('/iceland/?today=2026-10-04');
  try{
    const box=$('#day-timeline');assert.equal(box.hidden,false);
    assert.equal($$('.tl-row').length,8);assert.match(box.textContent,/日落前还有/);
    const end=()=>$$('.tl-row .tl-time').at(-1).textContent;
    const original=end();
    w.document.querySelector('[data-skip="4"]').click();            // Sólheimajökull, 60 min, optional
    assert.notEqual(end(),original);assert.equal($$('.tl-row.is-skipped').length,1);assert.match($$('.tl-row.is-skipped')[0].textContent,/Sólheimajökull/);
    $('.timeline-settings').open=true;
    w.document.querySelector('[data-shift="15"]').focus();
    w.document.querySelector('[data-shift="15"]').click();
    assert.equal(w.document.activeElement.dataset.shift,'15','time adjustment keeps keyboard focus after rerender');
    assert.equal($('.timeline-settings').open,true,'adjustment controls stay open');
    w.document.querySelector('[data-shift="15"]').click();
    assert.equal($('#tl-start').value,'09:00');
    assert.deepEqual(JSON.parse(w.localStorage.getItem('travel-plan:v1:iceland:2')),{start:'09:00',skipped:[4]});
    // Leaving at noon pushes the day past sunset; the page names the optional stops to drop.
    $('#tl-start').value='12:00';$('#tl-start').dispatchEvent(new w.Event('change',{bubbles:true}));
    assert.match($('.tl-summary').className,/tl-late/);assert.match($('.tl-summary').textContent,/比日落晚/);assert.match($('.tl-summary').textContent,/跳过「Kvernufoss/);
    w.document.querySelector('[data-plan-reset]').click();assert.equal(end(),original);assert.equal(w.localStorage.getItem('travel-plan:v1:iceland:2'),null);
  }finally{dom.window.close();}
});

test('visits and members-only stay notes live in this browser, work offline and never need an account',async()=>{
  const kit={schema:1,checklist:[],contacts:[],visits:[],pack:[{id:'p1',stopKey:'stop-f061786e32c40843',title:'入住方式',body:'自助入住，3 号楼，<b>钥匙盒</b>',updatedAt:5}]};
  const {dom,w,$,calls}=await page('/iceland/?today=2026-10-04',{online:false,storage:{'travel-kit:v1:iceland:guest':JSON.stringify({kit,revision:0,groupId:null})}});
  try{
    const bed=w.document.querySelector('[data-tools-day="2"][data-tools-stop="7"]');
    assert.match(bed.querySelector('.private-note').textContent,/仅此设备的个人草稿/);assert.match(bed.innerHTML,/&lt;b&gt;钥匙盒&lt;\/b&gt;/,'notes are escaped');
    assert.equal(calls.length,0,'offline start makes no account requests');
    w.document.querySelector('[data-visit="stop-812b1f56f432937b"]').click();
    const saved=JSON.parse(w.localStorage.getItem('travel-kit:v2:iceland:guest:personal'));
    assert.equal(saved.kit.visits.length,1);assert.equal(saved.kit.visits[0].id,'stop-812b1f56f432937b');assert.equal(saved.kit.pack.length,1);
    assert.match($('#today-card').textContent,/下一站\s*Gljúfrabúi/,'the next stop moves on after a visit');
    assert.equal(w.document.querySelector('[data-visit="stop-812b1f56f432937b"]').getAttribute('aria-pressed'),'true');
    w.document.querySelector('[data-visit="stop-812b1f56f432937b"]').click();
    assert.equal(JSON.parse(w.localStorage.getItem('travel-kit:v2:iceland:guest:personal')).kit.visits[0].deleted,true);
  }finally{dom.window.close();}
});

test('a signed-in member syncs the kit with the route\'s shared ledger and merges a concurrent change',async()=>{
  let server={revision:3,kit:{schema:1,checklist:[{id:'a',text:'订冰洞',kind:'task',owner:'选鲜',due:'2026-09-23',done:false,updatedAt:10}],pack:[],contacts:[],visits:[]}},puts=0;
  const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  const api=async(url,options)=>{
    if(url==='/api/cloud/me')return json({user:{id:'u1',name:'weizai'}});
    if(url==='/api/cloud/ledgers')return json({records:[{id:'shared-1',title:'冰岛账本',sourceRoute:'iceland',shared:{revision:1},ledger:{people:[1,2,3,4]}},{id:'shared-2',title:'别的旅行',sourceRoute:'brussels',shared:{revision:1},ledger:{people:[1]}}]});
    if(url==='/api/cloud/ledgers/shared-1/kit'&&options.method==='PUT'){
      puts++;const body=JSON.parse(options.body);assert.equal(options.headers['X-Travel-Request'],'1');
      if(puts===1){server={revision:4,kit:{...server.kit,contacts:[{id:'c',label:'保险热线',value:'+86 400',updatedAt:50}]}};return json({error:'stale',...server},409);}
      assert.equal(body.baseRevision,4);server={revision:5,kit:body.kit};return json(server);
    }
    if(url==='/api/cloud/ledgers/shared-1/kit')return json(server);
    throw new Error('unexpected '+url);
  };
  const {dom,w}=await page('/iceland/?today=2026-10-04',{api});
  try{
    await until(()=>w.travelKitStore.state.groups.length===1);
    await w.travelKitStore.chooseGroup('shared-1');
    await until(()=>w.travelKitStore.state.status==='synced');
    assert.equal(w.travelKitStore.state.group.id,'shared-1');assert.equal(w.travelKitStore.live('checklist').length,1);
    w.document.querySelector('[data-visit="stop-812b1f56f432937b"]').click();
    await until(()=>puts===2&&w.travelKitStore.state.status==='synced');
    assert.equal(server.kit.visits.length,1);assert.equal(server.kit.visits[0].by,'weizai');assert.equal(server.kit.contacts.length,1,'the other member\'s concurrent addition is kept');assert.equal(server.kit.checklist.length,1);
    assert(w.localStorage.getItem('travel-kit:v2:iceland:u1:shared-1'));assert.equal(w.localStorage.getItem('travel-kit:v2:iceland:guest:personal'),null,'account data never lands in the guest copy');
  }finally{dom.window.close();}
});

test('the second route renders with its own timezone, travel mode and no aurora panel',async()=>{
  const {dom,w,$}=await page('/brussels/?today=2026-10-10');
  try{
    assert.equal(w.travelTrip.currentDay,1);assert.match($('#today-card').textContent,/日落 19:0\d/);
    assert.match(w.document.querySelector('.stop-tools a').href,/travelmode=transit/);assert.equal($('#trip-aurora').hidden,true);
    assert.match($('#day-timeline').textContent,/路程/);assert.doesNotMatch($('#day-timeline').textContent,/车程/);
  }finally{dom.window.close();}
});

test('October 10 visits Bruges then Ghent and returns to the same hotel without a driving daylight warning',async()=>{
  const {dom,w,$,$$}=await page('/brussels/?today=2026-10-10');
  try{
    const day=w.travelTrip.days[1], names=day.s.map(stop=>stop.n);
    assert.equal(day.start,'07:30');
    assert.equal(names[0],names.at(-1));assert.equal(day.s.at(-1).bed,true);
    assert.equal(day.s.at(-1).id,'stop-dcaa91ab62736366');
    assert(names.indexOf('布鲁日站 Brugge')<names.indexOf('根特圣彼得站 Gent-Sint-Pieters'));
    assert.equal(names.filter(name=>name==='布鲁日站 Brugge').length,2);
    assert.equal(names.filter(name=>name==='根特圣彼得站 Gent-Sint-Pieters').length,2);
    assert.doesNotMatch(names.join(' '),/Atomium|原子塔/);
    assert.equal($$('.tl-row .tl-time').at(-1).textContent,'20:00');
    assert.match($('.tl-summary').textContent,/实际车次/);
    assert.doesNotMatch($('.tl-summary').textContent,/比日落晚|提前出发|跳过/);
    assert.equal($('[data-apply-suggestions]'),null);
    assert.doesNotMatch($('.tl-rows').textContent,/天黑后到|日出前到/);
    assert.match($('.tl-note').textContent,/用餐和候车计入停留/);
  }finally{dom.window.close();}
});


test('condition card distinguishes the selected date from today and keeps official checks as direct links',async()=>{
  const s=await page('/iceland/?today=2026-10-04#day=1&view=list');
  try{
    assert.equal(s.$('#condition-heading').textContent,'出行参考');
    assert.equal(s.$('#condition-date').textContent,'10/2 · 第 1 天');
    assert.equal(s.$$('#condition-links > a').length,3);
    assert.equal(s.$$('#condition-links details').length,0);
    assert.match(s.$('.tl-summary').textContent,/预计 18:05.*距日落约/);
    assert.doesNotMatch(s.$('.tl-summary').textContent,/任何一站|摸黑/);
    s.$$('.daychip')[2].click();
    assert.equal(s.$('#condition-heading').textContent,'今日状况');
    assert.equal(s.$('#condition-date').textContent,'10/4 · 第 3 天');
    await wait();
  }finally{s.dom.window.close();}
});

test('aurora summary keeps out-of-range forecasts quiet and does not present stale results as current',async()=>{
  const api=async url=>{
    if(url.startsWith('/api/aurora'))return Response.json({fetchedAt:new Date().toISOString(),kpAvailable:true,nights:[{date:'2026-09-23',cloud:20,kp:4}]});
    throw new Error('not signed in');
  };
  const s=await page('/iceland/?today=2026-09-23#day=1',{api});
  try{assert.equal(s.$('#aurora-headline').textContent,'极光预报尚未开放');}finally{s.dom.window.close();}
  const cached={fetchedAt:new Date().toISOString(),kpAvailable:true,nights:[{date:'2026-10-02',cloud:20,kp:4}]};
  const old=await page('/iceland/?today=2026-09-23#day=1',{online:false,storage:{'travel-aurora:iceland:0:1':JSON.stringify(cached)}});
  try{assert.match(old.$('#aurora-headline').textContent,/上次参考/);}finally{old.dom.window.close();}
});
