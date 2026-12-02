import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import core from '../assets/expenses-core.js';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const wait=(ms=5)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check){for(let n=0;n<400;n++){if(check())return;await wait();}assert(check(),'Timed out');}
const people=['self','lin'];
const expense=(id,cents,title)=>({id,type:'expense',status:'paid',title,category:'交通',currency:'CNY',amountMinor:cents,rateMicros:1000000,baseCents:cents,baseMode:'rate',payerId:'self',date:'2026-10-04',day:null,shares:core.equalShares(cents,people)});

// A tiny stand-in for the shared-ledger API with real revision checks.
function makeServer(){
  const ledger=core.blank();ledger.people.push({id:'lin',name:'小林'});ledger.entries.push(expense('hotel',60000,'酒店'));
  const state={revision:1,ledger,puts:0,failNext:null,closed:false};
  const record=()=>({id:'shared-1',title:'冰岛',sourceRoute:'iceland',ledger:structuredClone(state.ledger),shared:{revision:state.revision,owner:true,sourceId:null,closed:state.closed}});
  const api=async(path,{method='GET',data}={})=>{
    if(state.down)throw new TypeError('network');
    if(path==='ledgers')return {records:[record()]};
    if(path==='ledgers/shared-1'&&method==='POST'){
      state.puts++;
      if(state.failNext){const error=Object.assign(new Error('有人刚刚更新了账本'),{status:state.failNext});state.failNext=null;throw error;}
      if(data.baseRevision!==state.revision)throw Object.assign(new Error('有人刚刚更新了账本'),{status:409});
      core.validate(data.record.ledger);state.ledger=structuredClone(data.record.ledger);state.revision++;return {record:record()};
    }
    throw new Error('unexpected '+path);
  };
  return {state,api,otherMember(entry){state.ledger.entries.push(entry);state.revision++;}};
}
async function browser(storage,online){
  const dom=new JSDOM('<!doctype html><body></body>',{url:'https://travel.test/expenses/',runScripts:'outside-only'}),w=dom.window;
  let isOnline=online;Object.defineProperty(w.navigator,'onLine',{get:()=>isOnline,configurable:true});
  for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
  w.travelSyncBridge={getRecords:()=>[]};
  for(const file of ['expenses-core','ledger-merge','shared-ledgers'])w.eval(await read(`assets/${file}.js`));
  return {dom,w,shared:w.travelShared,setOnline(value){isOnline=value;},storage:()=>Object.fromEntries(Object.keys(w.localStorage).map(key=>[key,w.localStorage.getItem(key)]))};
}
const add=(shared,entry)=>{const record=shared.getRecords()[0],next=structuredClone(record.ledger);next.entries.push(entry);return shared.writeLedger(record.id,next,JSON.stringify(record.ledger));};
const titles=ledger=>[...ledger.entries.map(entry=>entry.title)].sort();

test('expenses recorded without a connection survive a reload and upload, merged, once the account reconnects',async()=>{
  const server=makeServer(),user={id:'u1',name:'weizai'};
  let one=await browser({},true);one.shared.configure({api:server.api,synchronize:async()=>{}});one.shared.setAccount(user);await one.shared.refresh();
  assert.equal(one.shared.getRecords()[0].ledger.entries.length,1);
  // Signal drops on the south coast.
  one.setOnline(false);
  await add(one.shared,expense('fuel',12000,'加油'));
  assert.equal(one.shared.pendingCount(),1);assert.equal(server.state.puts,0);assert.match(one.shared.statusText('shared-1'),/联网后自动同步/);
  const saved=one.storage();one.dom.window.close();

  // The page is reloaded while still offline: no session, only this device's copy of the last account.
  const two=await browser(saved,false);two.shared.configure({api:server.api,synchronize:async()=>{}});
  assert.equal(two.shared.getRecords().length,0);
  two.shared.setOfflineAccount(user);
  assert.deepEqual(titles(two.shared.getRecords()[0].ledger),['加油','酒店']);assert.equal(two.shared.offline,true);assert.match(two.shared.statusText(null),/可以继续记账|联网后/);
  await add(two.shared,expense('parking',1000,'停车'));
  await assert.rejects(two.shared.renameLedger('shared-1','新名字','冰岛'),/未连接账号/);
  await assert.rejects(two.shared.invite('shared-1'),/未连接账号/);
  assert.equal(server.state.puts,0,'nothing reaches the server without a verified session');

  // Meanwhile another member records lunch. Then the connection and the session come back.
  server.otherMember(expense('lunch',8000,'午餐'));
  two.setOnline(true);two.shared.setAccount(user);server.state.failNext=409;
  await two.shared.refresh();await until(()=>two.shared.pendingCount()===0);
  assert.deepEqual(titles(server.state.ledger),['停车','加油','午餐','酒店']);
  assert.deepEqual(titles(two.shared.getRecords()[0].ledger),['停车','加油','午餐','酒店']);
  assert.equal(server.state.puts,2,'one rejected attempt, one merged upload');assert.match(two.shared.statusText('shared-1'),/已同步给所有成员/);
  assert.equal(core.summary(server.state.ledger).people.self.paid,60000+12000+1000+8000);

  // Another account on the same device sees none of it.
  two.shared.setAccount({id:'u2',name:'other'});assert.equal(two.shared.getRecords().length,0);assert.equal(two.shared.pendingCount(),0);
  two.shared.setAccount(null);assert.equal(two.shared.getRecords().length,0);
  two.dom.window.close();
});

test('a conflicting offline edit keeps the other member\'s version, reports it, and a flaky network keeps the queue',async()=>{
  const server=makeServer(),user={id:'u1',name:'weizai'};
  const b=await browser({},true);b.shared.configure({api:server.api,synchronize:async()=>{}});b.shared.setAccount(user);await b.shared.refresh();
  b.setOnline(false);
  const record=b.shared.getRecords()[0],edited=structuredClone(record.ledger);Object.assign(edited.entries[0],expense('hotel',66000,'酒店（含早）'));
  await b.shared.writeLedger('shared-1',edited,JSON.stringify(record.ledger));
  Object.assign(server.state.ledger.entries[0],expense('hotel',58000,'酒店'));server.state.revision++;
  b.setOnline(true);server.state.down=true;
  await b.shared.refresh().catch(()=>{});await wait(30);
  assert.equal(b.shared.pendingCount(),1,'a failed upload stays queued');assert.equal(b.shared.getRecords()[0].ledger.entries[0].baseCents,66000);
  server.state.down=false;await b.shared.refresh();await until(()=>b.shared.pendingCount()===0);
  assert.equal(server.state.ledger.entries.length,1);assert.equal(server.state.ledger.entries[0].baseCents,58000);
  assert.equal(b.shared.conflictsFor('shared-1')[0].local.baseCents,66000);assert.match(b.shared.statusText('shared-1'),/同时修改.*酒店/);
  b.shared.clearConflicts('shared-1');assert.match(b.shared.statusText('shared-1'),/已同步给所有成员/);
  // A ledger that was closed while edits were queued is reported, not silently dropped.
  b.setOnline(false);await add(b.shared,expense('fuel',12000,'加油'));server.state.closed=true;b.setOnline(true);
  await b.shared.refresh();await until(()=>b.shared.pendingCount()===0);assert.match(b.shared.statusText('shared-1'),/已关闭/);
  b.dom.window.close();
});


test('new splits, multiple payers and settlement survive offline reload and concurrent upload',async()=>{
  const server=makeServer(),user={id:'redesign',name:'Test'};
  const one=await browser({},true);one.shared.configure({api:server.api,synchronize:async()=>{}});one.shared.setAccount(user);await one.shared.refresh();one.setOnline(false);
  const record=one.shared.getRecords()[0],next=structuredClone(record.ledger),entry=expense('multi',10001,'两人付款');
  Object.assign(entry,{payer:'self',participants:people,splitMode:'shares',splitValues:{self:1000000,lin:2000000},payers:[{member:'self',amount:4001},{member:'lin',amount:6000}],note:'离线备注',shares:core.split(10001,people,'shares',{self:1000000,lin:2000000},people)});
  next.people[0].budgetCents=50000;next.people[1].budgetCents=70000;next.poolKeeperId='self';next.categoryBudgets={'超市':12000};next.entries.push({...expense('pool-food',3000,'公款超市'),fromPool:true,category:'超市'});next.transfers.push({id:'pool-deposit',type:'pool_topup',from:'lin',to:'self',cents:9000,date:'2026-10-04'});next.entries.push(entry);next.transfers.push({id:'repaid',type:'settlement',from:'lin',to:'self',cents:1234,date:'2026-10-04'});
  await one.shared.writeLedger(record.id,next,JSON.stringify(record.ledger));const stored=one.storage();one.dom.window.close();
  const two=await browser(stored,false);try{two.shared.configure({api:server.api,synchronize:async()=>{}});two.shared.setOfflineAccount(user);assert.equal(two.shared.getRecords()[0].ledger.entries.find(e=>e.id==='multi').note,'离线备注');server.otherMember(expense('other',2000,'同行午餐'));two.setOnline(true);two.shared.setAccount(user);await two.shared.refresh();await until(()=>two.shared.pendingCount()===0);
    assert.deepEqual(server.state.ledger.people.map(p=>p.budgetCents),[50000,70000]);assert.deepEqual(server.state.ledger.entries.find(e=>e.id==='multi'),entry);assert.equal(server.state.ledger.transfers.find(t=>t.id==='repaid').type,'settlement');assert.equal(server.state.ledger.transfers.find(t=>t.id==='pool-deposit').type,'pool_topup');assert.equal(core.poolSummary(server.state.ledger).balance,6000);assert.equal(server.state.ledger.categoryBudgets['超市'],12000);assert.equal(Object.values(core.summary(server.state.ledger).people).reduce((n,p)=>n+p.balance,0),0);
  }finally{two.dom.window.close();}
});
