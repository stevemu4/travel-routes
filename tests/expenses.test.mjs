import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../assets/expenses-core.js';
import {validVault} from '../server/sync-api.mjs';
import {mergeRecords} from '../assets/sync-merge.js';

const blank=()=>({...core.blank('alice'),people:[{id:'alice',name:'我'},{id:'bob',name:'小林'},{id:'cara',name:'阿青'}]});
const expense=(id,cents,overrides={})=>({id,title:'住宿',type:'expense',status:'paid',category:'住宿',currency:'CNY',amountMinor:cents,rateMicros:1000000,baseCents:cents,baseMode:'rate',payerId:'alice',date:'2026-09-08',day:null,shares:core.equalShares(cents,['alice','bob','cara']),...overrides});
const refund=(id,cents,originalId='hotel')=>expense(id,cents,{type:'refund',title:'退款',originalId,shares:undefined});

test('purpose shortcuts preserve legacy ledgers, reject malformed imports, and allow a deliberately empty list',()=>{
  const ledger=blank();assert(core.purposes(ledger).some(p=>p.title==='酒店'&&p.category==='住宿'));assert.equal(ledger.purposes,undefined);
  const defaults=core.purposes(ledger);defaults[0].title='changed';assert.equal(core.purposes(ledger)[0].title,'酒店');
  ledger.purposes=[];assert.deepEqual(core.purposes(ledger),[]);assert(core.valid(ledger));
  for(const purposes of [null,[{id:'one',title:' ',category:'住宿'}],[{id:'one',title:'酒店',category:'不存在'}],[{id:'one',title:'酒店',category:'住宿'},{id:'two',title:'酒店',category:'其他'}],[{id:'same',title:'酒店',category:'住宿'},{id:'same',title:'晚餐',category:'餐饮'}]])assert.equal(core.valid({...ledger,purposes}),false);
});

test('currency conversion uses integer decimal arithmetic, fixed rates and currency precision',()=>{
  assert.equal(core.decimal('0.29'),29);assert.equal(core.decimal('7.123456',6),7123456);
  assert.equal(core.converted(1999,'EUR',8000000),15992);
  assert.equal(core.converted(10000,'ISK',52000),52000);
  assert.equal(core.converted(1,'USD',7123456),7);
  for(const value of ['-1','NaN','Infinity','1e3','0.001','1,000'])assert.throws(()=>core.decimal(value));
  assert.throws(()=>core.decimal('1.5',0));assert.throws(()=>core.converted(100,'ABC',1));
  const ledger=blank();ledger.entries=[expense('foreign',15000,{currency:'EUR',amountMinor:1999,rateMicros:8000000,baseMode:'actual',shares:core.equalShares(15000,['alice','bob','cara'])})];assert.equal(core.summary(ledger).paid,15000);
});
test('personal spend, group spend, plans and payments stay distinct; conversion replaces a plan',()=>{
  let ledger=blank();ledger.entries=[expense('hotel',200000,{shares:core.equalShares(200000,['alice','bob'])}),expense('coffee',3500,{category:'餐饮',shares:[{personId:'alice',cents:3500}]}),expense('car',90000,{status:'planned'})];
  let s=core.summary(ledger);assert.equal(s.paid,203500);assert.equal(s.forecast,293500);assert.equal(s.people.alice.owed,103500);assert.equal(s.people.alice.paid,203500);assert.deepEqual(s.settlements,[{from:'bob',to:'alice',cents:100000}]);
  ledger=core.upsert(ledger,{...ledger.entries[2],status:'paid'});s=core.summary(ledger);assert.equal(s.forecast,293500);assert.equal(s.planned,0);assert.equal(ledger.entries.length,3);
});
test('odd cents, custom splits, partial and complete refunds conserve the exact total',()=>{
  let ledger=blank();ledger.entries=[expense('hotel',10001,{shares:[{personId:'alice',cents:2000},{personId:'bob',cents:3000},{personId:'cara',cents:5001}]})];
  ledger=core.upsert(ledger,refund('refund1',3333));let s=core.summary(ledger);assert.equal(s.paid,6668);assert.equal(Object.values(s.people).reduce((n,p)=>n+p.owed,0),6668);
  ledger=core.upsert(ledger,refund('refund2',6668));s=core.summary(ledger);assert.equal(s.paid,0);assert(Object.values(s.people).every(p=>p.owed===0));assert.deepEqual(s.settlements,[]);
  assert.throws(()=>core.upsert(ledger,refund('extra',1)),/不能超过/);
  assert.throws(()=>core.markDeleted(ledger,'hotel'),/原支出/);
  ledger=core.markDeleted(ledger,'refund1');assert.equal(core.summary(ledger).paid,3333);
  assert.equal(core.summary(core.markDeleted(ledger,'refund1',false)).paid,0);
  assert.deepEqual(core.equalShares(100,['alice','bob','cara']).map(s=>s.cents),[34,33,33]);
});
test('settlement payments and their reversal change balances without changing expenditure',()=>{
  const ledger=blank();ledger.entries=[expense('hotel',9000)];ledger.transfers=[{id:'t1',from:'bob',to:'alice',cents:2000,date:'2026-09-08'}];
  let s=core.summary(ledger);assert.equal(s.paid,9000);assert.equal(s.people.bob.balance,-1000);assert.equal(s.people.alice.balance,4000);
  for(const [i,t] of s.settlements.entries())ledger.transfers.push({id:'settle'+i,...t,date:'2026-09-08'});
  s=core.summary(ledger);assert.equal(s.paid,9000);assert.deepEqual(s.settlements,[]);
  assert.equal(core.summary(core.markDeleted(ledger,'t1',true,'transfers')).people.bob.balance,-2000);
  ledger.entries.push(refund('refund',9000));s=core.summary(ledger);assert.equal(s.paid,0);assert.equal(s.people.alice.balance,-6000);
});
test('invalid imports and stale financial fields cannot enter the vault; legacy records remain valid',()=>{
  const record={id:'trip',title:'旅行',updatedAt:'now',snapshot:{},history:[]};
  assert(validVault({schema:1,records:[record]}));record.ledger=blank();assert(validVault({schema:1,records:[record]}));
  for(const mutate of [l=>l.entries=[expense('bad',100,{shares:[{personId:'bob',cents:99}]})],l=>l.selfId='missing',l=>l.entries=[expense('bad',100,{date:'2026-02-30'})],l=>l.entries=[expense('bad',100,{currency:'CNY',rateMicros:2})],l=>l.entries=[refund('bad',100)],l=>l.people.push(l.people[0])]){const bad=structuredClone(record);mutate(bad.ledger);assert.equal(validVault({schema:1,records:[bad]}),false);}
});
test('shared statement hides all own personal expenses by default and keeps matching settlement totals',()=>{
  const ledger=blank();ledger.entries=[expense('hotel',9000),expense('private',8000,{title:'私人礼物',shares:[{personId:'alice',cents:8000}]}),refund('private-refund',1000,'private')];ledger.entries[2].title='私人退款';
  const shared=core.shareText(ledger,'冰岛');assert(!shared.includes('私人'));assert(shared.includes('¥90.00'));assert(shared.includes('小林 → 我 ¥30.00'));assert(core.shareText(ledger,'冰岛',true).includes('私人礼物'));
});
test('concurrent ledger changes retain a local conflict copy including every financial record',()=>{
  const record={id:'trip',title:'冰岛',updatedAt:'now',snapshot:{},history:[],ledger:blank()};const local=structuredClone(record),remote=structuredClone(record);
  local.ledger.entries.push(expense('local',100));remote.ledger.entries.push(expense('remote',200));
  const result=mergeRecords([record],[local],[remote],()=> 'conflict');assert.equal(result.records.length,2);assert.equal(result.records.find(r=>r.id==='trip').ledger.entries[0].id,'remote');assert.equal(result.records.find(r=>r.id==='conflict').ledger.entries[0].id,'local');
});
test('settling mixed payers conserves balances across repeated uneven splits and refunds',()=>{
  const ledger=blank();for(let i=1;i<=60;i++)ledger.entries.push(expense('e'+i,i*73+1,{payerId:ledger.people[i%3].id}));
  const s=core.summary(ledger);assert.equal(Object.values(s.people).reduce((n,p)=>n+p.balance,0),0);assert.equal(Object.values(s.people).reduce((n,p)=>n+p.owed,0),s.paid);
  ledger.transfers=s.settlements.map((t,i)=>({...t,id:'t'+i,date:'2026-09-08'}));assert.deepEqual(core.summary(ledger).settlements,[]);
});

test('first save records creation time independently of attribution date and preserves it on edit/restore',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-09-18T08:00:00.000Z')});
  let ledger=core.upsert(blank(),expense('hotel',9000,{date:'2026-10-03',status:'planned'}));
  assert.equal(ledger.entries[0].createdAt,'2026-09-18T08:00:00.000Z');assert.equal(ledger.entries[0].date,'2026-10-03');
  t.mock.timers.setTime(Date.parse('2026-09-19T08:00:00.000Z'));
  ledger=core.upsert(ledger,{...ledger.entries[0],date:'2026-10-04',status:'paid',createdAt:'2026-09-19T08:00:00.000Z'});
  assert.equal(ledger.entries[0].createdAt,'2026-09-18T08:00:00.000Z');assert.equal(ledger.entries[0].date,'2026-10-04');
  ledger=core.markDeleted(core.markDeleted(ledger,'hotel'),'hotel',false);assert.equal(ledger.entries[0].createdAt,'2026-09-18T08:00:00.000Z');
  ledger=core.upsert(ledger,refund('refund1',100));assert.equal(ledger.entries[1].createdAt,'2026-09-19T08:00:00.000Z');
  assert.match(core.shareText(ledger,'旅行'),/消费日期：2026-10-04/);
});

test('legacy entries remain undated on edit and optional creation timestamps are validated by the vault',()=>{
  let ledger=blank();ledger.entries=[expense('old',100)];
  ledger=core.upsert(ledger,{...ledger.entries[0],title:'修改旧账目',createdAt:'2026-09-18T08:00:00.000Z'});assert.equal(ledger.entries[0].createdAt,undefined);
  const record={id:'trip',title:'旅行',updatedAt:'now',snapshot:{},history:[],ledger};assert(validVault({schema:1,records:[record]}));
  for(const createdAt of [null,123,'invalid','2026-02-30T08:00:00.000Z','2026-09-18']){ledger.entries[0].createdAt=createdAt;assert.equal(validVault({schema:1,records:[record]}),false);}
  ledger.entries[0].createdAt='2026-09-18T08:00:00.000Z';assert(validVault({schema:1,records:[record]}));
});

test('daily allocation preserves every cent across people and days, without changing settlement',()=>{
  for(const cents of [1,2,7,100,10001,280000,core.MAX]){
    const entry=expense('rent',cents,{date:'2026-10-02',dateEnd:'2026-10-08'}),ledger=blank();ledger.entries=[entry];
    const rows=core.entryDates(entry).map(date=>core.allocation(entry,date));assert.equal(rows.length,7);assert.equal(rows.reduce((n,r)=>n+r.baseCents,0),cents);
    assert(Math.max(...rows.map(r=>r.baseCents))-Math.min(...rows.map(r=>r.baseCents))<=1);
    entry.shares.forEach((share,i)=>{assert.equal(rows.reduce((n,r)=>n+r.shares[i].cents,0),share.cents);assert(Math.max(...rows.map(r=>r.shares[i].cents))-Math.min(...rows.map(r=>r.shares[i].cents))<=1);});
    assert.equal(core.summary(ledger).paid,cents);assert.equal(core.allocation(entry,'2026-10-09'),null);
    const single=structuredClone(ledger);delete single.entries[0].dateEnd;assert.deepEqual(core.summary(ledger),core.summary(single));
  }
  const entry=expense('custom',10001,{dateEnd:'2026-09-14',shares:[{personId:'alice',cents:2000},{personId:'bob',cents:0},{personId:'cara',cents:8001}]});
  const rows=core.entryDates(entry).map(date=>core.allocation(entry,date));assert.equal(rows.reduce((n,r)=>n+r.shares[2].cents,0),8001);assert(rows.every(r=>r.shares[1].cents===0));
});
test('calendar ranges validate on the server, include endpoints, and keep refunds single-day',()=>{
  const ledger=blank(),record={id:'trip',title:'旅行',updatedAt:'now',snapshot:{},history:[],ledger};
  for(const [date,dateEnd,count] of [['2028-02-28','2028-03-01',3],['2026-12-31','2027-01-01',2],['2026-03-07','2026-03-09',3],['2026-10-02','2026-10-02',1]]){ledger.entries=[expense('rent',10001,{date,dateEnd})];assert(validVault({schema:1,records:[record]}));assert.equal(core.entryDates(ledger.entries[0]).length,count);}
  for(const [date,dateEnd] of [['2026-10-02','2026-10-01'],['','2026-10-08'],['2026-02-28','2026-02-30'],['2026-01-01','2027-01-02'],['2026-01-01',null],['2026-01-01','']]){ledger.entries=[expense('rent',100,{date,dateEnd})];assert.equal(validVault({schema:1,records:[record]}),false);}
  ledger.entries=[expense('hotel',10001,{dateEnd:'2026-09-14'}),refund('refund1',1),refund('refund2',5000)];
  const before=core.summary(ledger);assert.equal(before.paid,5000);assert.equal(core.allocation(ledger.entries[1],'2026-09-08').baseCents,1);
  assert.match(core.shareText(ledger,'旅程'),/2026-09-14/);assert.match(core.shareText(ledger,'旅程'),/天均摊/);
  ledger.entries[1].dateEnd='2026-09-09';assert.equal(core.valid(ledger),false);
});
