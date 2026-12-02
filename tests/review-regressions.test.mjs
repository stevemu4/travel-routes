import {authorizedRoutes} from './authorized-routes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import kitCore from '../assets/kit-core.js';
import core from '../assets/expenses-core.js';
import merger from '../assets/ledger-merge.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const wait=(ms=5)=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await wait();}assert(fn(),'Timed out');}
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const ok=x=>({ok:true,status:200,json:async()=>structuredClone(x)});
const note={id:'a-note',stopKey:'general',title:'A note',body:'A-PRIVATE-TEST',updatedAt:1000};
const seeded=()=>({...kitCore.blank(),pack:[structuredClone(note)]});
const record=id=>({id,title:id,sourceRoute:'iceland',shared:{closed:false},ledger:{people:[{id:'self'}]}});
async function kitBrowser(fetch,storage={},online=true){
 const dom=new JSDOM('<body></body>',{url:'https://travel.test/kit/',runScripts:'outside-only'}),w=dom.window;
 Object.defineProperty(w.navigator,'onLine',{value:online});
 for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
 w.fetch=fetch;
 for(const f of ['kit-core','kit-sync'])w.eval(await read('assets/'+f+'.js'));
 return {dom,w,s:w.travelKitStore};
}
test('kit groups and personal drafts remain separate across selection, imports and reloads',async()=>{
 const kits={a:seeded(),b:kitCore.blank()},puts=[];
 const fetch=async(url,opts={})=>{
  if(url.endsWith('/me'))return ok({user:{id:'u1',name:'one'}});
  if(url.endsWith('/ledgers'))return ok({records:[record('a'),record('b')]});
  const id=url.split('/').at(-2);
  if(opts.method==='PUT'){kits[id]=JSON.parse(opts.body).kit;puts.push(id);}
  return ok({revision:1,kit:kits[id]});
 };
 const b=await kitBrowser(fetch);
 try{
  await b.s.init({slug:'iceland'});assert.equal(b.s.state.group,null);
  b.s.upsert('contacts',{id:'personal',label:'My phone',value:'123'});
  await b.s.chooseGroup('a');assert.equal(b.s.kit.contacts.length,0);assert.equal(b.s.kit.pack.length,1);
  await b.s.chooseGroup('b');assert.equal(b.s.kit.pack.length,0);assert.equal(kits.b.pack.length,0);assert.deepEqual(puts,[]);
  b.s.adoptPersonal();await b.s.sync();assert.equal(kits.b.contacts.length,1);assert.equal(kits.b.pack.length,0);
  await b.s.chooseGroup('a');assert.equal(b.s.kit.pack[0].body,note.body);assert.equal(b.s.kit.contacts.length,0);
  await b.s.chooseGroup('');assert.equal(b.s.kit.contacts.length,1);assert.equal(b.s.kit.pack.length,0);
  const storage=Object.fromEntries(Object.keys(b.w.localStorage).map(k=>[k,b.w.localStorage.getItem(k)]));
  const reload=await kitBrowser(fetch,storage);
  try{await reload.s.init({slug:'iceland'});assert.equal(reload.s.state.group,null);assert.equal(reload.s.kit.contacts.length,1);}finally{reload.dom.window.close();}
 }finally{b.dom.window.close();}
});
for(const phase of ['GET','PUT'])test('stale kit '+phase+' cannot cross an account boundary',async()=>{
 let account='A',slow=false;const started=deferred(),release=deferred();
 const b=await kitBrowser(async(url,opts={})=>{
  if(url.endsWith('/me'))return ok({user:{id:account,name:account}});
  if(url.endsWith('/ledgers'))return ok({records:[record(account==='A'?'a':'b')]});
  const id=url.split('/').at(-2);
  if(id==='a'&&opts.method===phase&&slow){started.resolve();await release.promise;return ok({revision:2,kit:seeded()});}
  return ok({revision:1,kit:kitCore.blank()});
 });
 try{
  await b.s.init({slug:'iceland'});let request;
  if(phase==='GET'){slow=true;request=b.s.chooseGroup('a');}
  else{await b.s.chooseGroup('a');b.s.upsert('pack',note);slow=true;request=b.s.sync();}
  await started.promise;account='B';await b.s.reconnect();assert.equal(b.s.state.identity.id,'B');
  await b.s.chooseGroup('b');release.resolve();await request;
  assert.equal(b.s.kit.pack.length,0);
  for(const k of Object.keys(b.w.localStorage).filter(k=>k.includes(':B:')))assert(!b.w.localStorage.getItem(k).includes(note.body));
 }finally{release.resolve();b.dom.window.close();}
});
test('out-of-order me responses and group responses cannot restore obsolete selection',async()=>{
 let account='A',slow=false;const started=deferred(),release=deferred();
 const b=await kitBrowser(async(url,opts)=>{
  if(url.endsWith('/me')){
   const id=account;if(slow){slow=false;started.resolve();await release.promise;}return ok({user:{id,name:id}});
  }
  if(url.endsWith('/ledgers'))return ok({records:[record('a'),record('b')]});
  return ok({revision:1,kit:kitCore.blank()});
 });
 try{
  await b.s.init({slug:'iceland'});slow=true;const first=b.s.reconnect();await started.promise;
  account='B';await b.s.reconnect();release.resolve();await first;
  assert.equal(b.s.state.identity.id,'B');
 }finally{release.resolve();b.dom.window.close();}
});
test('offline kit edits fail atomically and preserve prior data on quota errors',async()=>{
 const b=await kitBrowser(async()=>{throw Error('network');},{},false);
 try{
  await b.s.init({slug:'iceland'});b.s.upsert('pack',note);
  const previous=JSON.stringify(b.s.kit),saved=b.w.localStorage.getItem('travel-kit:v2:iceland:guest:personal');
  b.w.Storage.prototype.setItem=function(){throw new b.w.DOMException('full','QuotaExceededError');};
  assert.throws(()=>b.s.upsert('pack',{...note,body:'changed'}),/存储空间/);
  assert.throws(()=>b.s.remove('pack',note.id),/存储空间/);
  assert.throws(()=>b.s.upsertMany('pack',[{...note,id:'b'},{...note,id:'c'}]),/存储空间/);
  assert.equal(JSON.stringify(b.s.kit),previous);assert.equal(b.w.localStorage.getItem('travel-kit:v2:iceland:guest:personal'),saved);
 }finally{b.dom.window.close();}
});
test('kit form retains text and never announces a successful save when storage is full',async()=>{
 const dom=new JSDOM(await read('dist/kit/index.html'),{url:'https://travel.test/kit/?trip=iceland#pack',runScripts:'outside-only'}),w=dom.window;
 try{
  Object.defineProperty(w.navigator,'onLine',{value:false});w.HTMLElement.prototype.scrollIntoView=function(){};
  for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
  w.TRAVEL_KIT_ROUTES=authorizedRoutes();
  for(const f of ['kit-core','kit-sync','kit'])w.eval(await read('assets/'+f+'.js'));await wait();
  const form=w.document.getElementById('form-pack');form.elements.title.value='keep';form.elements.body.value='keep body';
  w.Storage.prototype.setItem=function(){throw new w.DOMException('full','QuotaExceededError');};
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(form.elements.body.value,'keep body');assert.equal(w.travelKitStore.kit.pack.length,0);
  assert.match(w.document.getElementById('kit-notice').textContent,/未能保存/);
 }finally{dom.window.close();}
});

async function expenseUI(){
 const dom=new JSDOM(await read('dist/expenses/index.html'),{url:'https://travel.test/expenses/',runScripts:'outside-only'}),w=dom.window,observers=[];
 w.TextEncoder=TextEncoder;w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const Observer=w.MutationObserver;w.MutationObserver=class extends Observer{constructor(cb){super(cb);observers.push(this);}};
 w.fetch=async()=>ok({date:'2026-09-18',rates:{USD:7000000,ISK:50000},fetchedAt:new Date().toISOString()});
 w.eval(await read('assets/expenses-core.js'));
 for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
 w.eval(await read('assets/expenses.js'));
 const get=id=>w.document.getElementById(id),action=name=>w.document.querySelector('[data-action="'+name+'"]').click();
 const set=(id,v)=>{get(id).value=v;get(id).dispatchEvent(new w.Event('input',{bubbles:true}));};
 const change=(id,v)=>{get(id).value=v;get(id).dispatchEvent(new w.Event('change',{bubbles:true}));};
 const submit=async()=>{get('ex-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await wait();};
 action('new-ledger');set('ex-new-title','FX regression');await submit();
 return {w,get,action,set,change,submit,close(){observers.forEach(o=>o.disconnect());dom.window.close();}};
}
test('FX helper leaves existing entries and refunds fixed but prefills genuinely new expenses',async()=>{
 const ui=await expenseUI();const {w,get,action,set,change,submit}=ui;
 try{
  action('add');set('ex-entry-title','existing');change('ex-entry-currency','USD');set('ex-entry-rate','1');set('ex-entry-amount','100');await submit();
  w.eval(await read('assets/fx-assist.js'));
  action('edit');await wait();assert.equal(get('ex-entry-rate').value,'1');set('ex-entry-title','renamed');await submit();
  assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].baseCents,10000);
  action('refund');await wait();assert.equal(get('ex-entry-rate').value,'1');action('close');
  action('add');await wait();change('ex-entry-currency','USD');await wait();assert.equal(get('ex-entry-rate').value,'7');
  change('ex-entry-currency','ISK');await wait();assert.equal(get('ex-entry-rate').value,'0.05');
 }finally{ui.close();}
});
test('FX response cannot overwrite a manually typed 1 or actual RMB charge',async()=>{
 const ui=await expenseUI();const {w,get,action,set,change}=ui;const response=deferred();
 try{
  w.fetch=async()=>{await response.promise;return ok({date:'2026-09-18',rates:{USD:7000000}});};
  w.eval(await read('assets/fx-assist.js'));action('add');await wait();change('ex-entry-currency','USD');await wait();
  set('ex-entry-rate','1');response.resolve();await wait();assert.equal(get('ex-entry-rate').value,'1');
  action('close');action('add');await wait();change('ex-entry-currency','USD');set('ex-entry-actual','123');await wait();
  assert.equal(get('ex-entry-rate').value,'');
 }finally{response.resolve();ui.close();}
});
const expense=(id,cents)=>({id,type:'expense',status:'paid',title:id,category:'住宿',currency:'CNY',amountMinor:cents,rateMicros:1000000,baseCents:cents,baseMode:'rate',payerId:'self',date:'2026-10-03',day:null,shares:[{personId:'self',cents}]});
const refund=id=>({id,type:'refund',status:'paid',title:id,category:'住宿',currency:'CNY',amountMinor:40000,rateMicros:1000000,baseCents:40000,baseMode:'rate',payerId:'self',date:'2026-10-04',day:null,originalId:'hotel'});
test('invalid combined refunds do not discard independent budgets, purposes or removals',()=>{
 const base=core.blank();base.entries.push(expense('hotel',60000));base.people.push({id:'unused',name:'Unused'});base.purposes=[{id:'old',title:'Old',category:'住宿'}];
 const local=structuredClone(base),remote=structuredClone(base);
 local.budgetCents=123400;local.personalBudgetCents=20000;local.purposes=[{id:'new',title:'New',category:'餐饮'}];local.people.pop();
 local.entries.push(refund('local'));remote.entries.push(refund('remote'));
 const result=merger.merge(base,local,remote,core.validate);
 assert.equal(result.ledger.budgetCents,123400);assert.equal(result.ledger.personalBudgetCents,20000);
 assert.deepEqual(result.ledger.purposes,local.purposes);assert.equal(result.ledger.people.length,1);
 assert.equal(result.conflicts.length,1);assert.equal(result.conflicts[0].id,'local');core.validate(result.ledger);
});
async function sharedBrowser(storage={},online=true){
 const dom=new JSDOM('<body></body>',{url:'https://travel.test/expenses/',runScripts:'outside-only'}),w=dom.window;let connected=online;
 Object.defineProperty(w.navigator,'onLine',{get:()=>connected});w.travelSyncBridge={getRecords:()=>[]};
 for(const [k,v] of Object.entries(storage))w.localStorage.setItem(k,v);
 for(const f of ['expenses-core','ledger-merge','shared-ledgers'])w.eval(await read('assets/'+f+'.js'));
 return {dom,w,s:w.travelShared,setOnline(v){connected=v;},storage:()=>Object.fromEntries(Object.keys(w.localStorage).map(k=>[k,w.localStorage.getItem(k)]))};
}
test('a rejected save retains previous pending edits, and online quota errors never claim success',async()=>{
 const b=await sharedBrowser();let remote=core.blank(),revision=1,puts=0;
 const record=()=>({id:'shared-1',title:'trip',ledger:structuredClone(remote),shared:{revision,closed:false}});
 b.s.configure({api:async(path,{data}={})=>{if(path==='ledgers')return {records:[record()]};remote=structuredClone(data.record.ledger);revision++;puts++;return {record:record()};},synchronize:async()=>{}});
 try{
  b.s.setAccount({id:'u1',name:'one'});await b.s.refresh();b.setOnline(false);
  let r=b.s.getRecords()[0];await b.s.writeLedger(r.id,{...r.ledger,budgetCents:10000},JSON.stringify(r.ledger));
  const write=b.w.Storage.prototype.setItem;b.w.Storage.prototype.setItem=function(){throw new b.w.DOMException('full','QuotaExceededError');};
  for(const online of [false,true]){
   b.setOnline(online);r=b.s.getRecords()[0];await assert.rejects(b.s.writeLedger(r.id,{...r.ledger,budgetCents:20000},JSON.stringify(r.ledger)),/存储空间/);
   assert.equal(b.s.pendingCount(),1);assert.equal(b.s.getRecords()[0].ledger.budgetCents,10000);assert.equal(puts,0);
  }
  b.w.Storage.prototype.setItem=write;b.setOnline(true);await b.s.refresh();await until(()=>b.s.pendingCount()===0);
  assert.equal(remote.budgetCents,10000);assert.equal(puts,1);
 }finally{b.dom.window.close();}
});
test('rejected conflict versions survive reload, unrelated uploads and explicit clearing failures',async()=>{
 let remote=core.blank();remote.entries.push(expense('hotel',60000));let revision=1;
 const record=()=>({id:'shared-1',title:'trip',ledger:structuredClone(remote),shared:{revision,closed:false}});
 const api=async(path,{data}={})=>{if(path==='ledgers')return {records:[record()]};remote=structuredClone(data.record.ledger);revision++;return {record:record()};};
 const b=await sharedBrowser();
 try{
  b.s.configure({api,synchronize:async()=>{}});b.s.setAccount({id:'u1',name:'one'});await b.s.refresh();b.setOnline(false);
  let r=b.s.getRecords()[0],local=structuredClone(r.ledger);local.entries[0]=expense('hotel',66000);await b.s.writeLedger(r.id,local,JSON.stringify(r.ledger));
  remote.entries[0]=expense('hotel',58000);revision++;b.setOnline(true);await b.s.refresh();await until(()=>b.s.pendingCount()===0);
  const reload=await sharedBrowser(b.storage());
  try{
   reload.s.configure({api,synchronize:async()=>{}});reload.s.setAccount({id:'u1',name:'one'});
   assert.equal(reload.s.conflictsFor('shared-1')[0].local.baseCents,66000);
   r=reload.s.getRecords()[0];await reload.s.writeLedger(r.id,{...r.ledger,budgetCents:80000},JSON.stringify(r.ledger));
   assert.equal(reload.s.conflictsFor('shared-1').length,1);
   reload.w.Storage.prototype.setItem=function(){throw new reload.w.DOMException('full','QuotaExceededError');};
   assert.throws(()=>reload.s.clearConflicts('shared-1'),/存储空间/);assert.equal(reload.s.conflictsFor('shared-1').length,1);
  }finally{reload.dom.window.close();}
 }finally{b.dom.window.close();}
});
test('stable stop identifiers survive reordering and legacy position notes stay unbound',async()=>{
 const trip=JSON.parse(await read('data/trips/iceland.json')),first=trip.days[0].s[0],second=trip.days[0].s[1];
 assert.match(first.id,/^stop-/);assert.notEqual(first.id,second.id);
 const kit={...kitCore.blank(),pack:[{...note,stopKey:first.id}]};
 [trip.days[0].s[0],trip.days[0].s[1]]=[second,first];
 assert.equal(kit.pack[0].stopKey,trip.days[0].s[1].id);kitCore.validate(kit);
 const dom=new JSDOM(await read('dist/kit/index.html'),{url:'https://travel.test/kit/?trip=iceland#pack',runScripts:'outside-only'}),w=dom.window;
 try{
  Object.defineProperty(w.navigator,'onLine',{value:false});
  w.localStorage.setItem('travel-kit:v1:iceland:guest',JSON.stringify({kit:{...kitCore.blank(),pack:[{...note,stopKey:'d1s1'}]},revision:0}));
  for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
  w.TRAVEL_KIT_ROUTES=authorizedRoutes();
  for(const f of ['kit-core','kit-sync','kit'])w.eval(await read('assets/'+f+'.js'));
  await wait();assert.match(w.document.getElementById('list-pack').textContent,/未绑定的旧版站点/);
 }finally{dom.window.close();}
});
test('Belgian police emergency label is correct in source and public output',async()=>{
 const trip=JSON.parse(await read('data/trips/brussels.json'));
 assert.match(trip.emergency.find(x=>x.tel==='101').label,/紧急援助/);
 assert(!(await read('dist/brussels/index.html')).includes('非紧急报案'));
});

test('kit pauses upload while verifying the current session and resumes after verification',async()=>{
 let hold=false,puts=0;const started=deferred(),release=deferred();
 const b=await kitBrowser(async(url,opts={})=>{
  if(url.endsWith('/me')){if(hold){started.resolve();await release.promise;}return ok({user:{id:'u1',name:'one'}});}
  if(url.endsWith('/ledgers'))return ok({records:[record('a')]});
  if(opts.method==='PUT'){puts++;return ok({revision:2,kit:JSON.parse(opts.body).kit});}
  return ok({revision:1,kit:kitCore.blank()});
 });
 try{
  await b.s.init({slug:'iceland'});await b.s.chooseGroup('a');b.s.upsert('pack',note);
  hold=true;const checking=b.s.reconnect();await started.promise;await b.s.sync();assert.equal(puts,0);
  release.resolve();await checking;assert.equal(puts,1);
 }finally{release.resolve();b.dom.window.close();}
});
test('kit form drafts cannot follow a group or account switch',async()=>{
 let account='u1';
 const dom=new JSDOM(await read('dist/kit/index.html'),{url:'https://travel.test/kit/?trip=iceland#pack',runScripts:'outside-only'}),w=dom.window;
 try{
  w.eval(await read('assets/motion-core.js'));
  w.fetch=async(url)=>{
   if(url.endsWith('/me'))return ok({user:{id:account,name:account}});
   if(url.endsWith('/ledgers'))return ok({records:[record('a'),record('b')]});
   return ok({revision:1,kit:kitCore.blank()});
  };
  for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
  w.TRAVEL_KIT_ROUTES=authorizedRoutes();
  for(const f of ['kit-core','kit-sync','kit'])w.eval(await read('assets/'+f+'.js'));
  await until(()=>w.travelKitStore.state.groups.length===2);
  await w.travelKitStore.chooseGroup('a');
  const form=w.document.getElementById('form-pack');form.elements.title.value='A draft';form.elements.body.value='A draft body';
  const choose=()=>{const select=w.document.getElementById('kit-group');select.value='b';select.dispatchEvent(new w.Event('change',{bubbles:true}));};
  choose();w.document.querySelector('[data-tr-cancel]').click();await wait();assert.equal(w.travelKitStore.state.group.id,'a');assert.equal(form.elements.body.value,'A draft body');
  choose();w.document.querySelector('[data-tr-accept]').click();await until(()=>w.travelKitStore.state.group.id==='b');assert.equal(form.elements.body.value,'');
  form.elements.body.value='B draft';account='u2';await w.travelKitStore.reconnect();assert.equal(form.elements.body.value,'');
 }finally{dom.window.close();}
});
