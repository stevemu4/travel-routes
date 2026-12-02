import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import core from '../assets/expenses-core.js';
import merger from '../assets/ledger-merge.js';
const fixture=JSON.parse(await readFile(new URL('./fixtures/ledger-baseline.json',import.meta.url)));
const ledger=()=>({...core.blank('a'),people:['a','b','c','d'].map(id=>({id,name:id}))});
const entry=(extra={})=>({id:'e',type:'expense',title:'晚餐',status:'paid',category:'餐饮',currency:'CNY',amountMinor:10001,baseCents:10001,baseMode:'rate',rateMicros:1000000,payerId:'a',date:'2026-10-02',day:null,shares:core.equalShares(10001,['a','b','c','d']),...extra});
test('legacy fixture from baseline commit retains exact paid, owed and net amounts without mutation',()=>{
 for(const sample of fixture.cases){const before=JSON.stringify(sample.ledger),s=core.summary(sample.ledger);assert.equal(s.paid,sample.expected.paid);assert.equal(s.planned,sample.expected.planned);assert.deepEqual(s.people,sample.expected.people);for(const [c,v] of Object.entries(sample.expected.categories))assert.equal(s.categories[c],v);const normalized={...sample.ledger,entries:sample.ledger.entries.map(core.normalizeEntry)};assert.deepEqual(core.summary(normalized).people,s.people);assert.equal(JSON.stringify(sample.ledger),before);}
});
test('legacy participants come from the historical share snapshot even after more members join',()=>{
 const l=ledger();l.entries=[entry({shares:[{personId:'a',cents:10001}]})];assert.deepEqual(core.normalizeEntry(l.entries[0]).participants,['a']);
 l.entries[0].shares=core.equalShares(10001,['a','c']);assert.deepEqual(core.normalizeEntry(l.entries[0]).participants,['a','c']);assert.equal(core.summary(l).people.d.owed,0);
});
test('equal splits assign remainders by fixed member order, regardless of selection order',()=>{
 assert.deepEqual(core.split(101,['d','b','a'],'equal',{},['a','b','c','d']),[{personId:'a',cents:34},{personId:'b',cents:34},{personId:'d',cents:33}]);
});
test('shares, exact amounts and percentages conserve every cent including small totals',()=>{
 for(let cents=1;cents<=103;cents++){
  for(const [mode,values] of [['shares',{a:1000000,b:2000000,c:3000000}],['percent',{a:33333333,b:33333333,c:33333334}]]){
   const shares=core.split(cents,['c','b','a'],mode,values,['a','b','c']);assert.equal(shares.reduce((n,p)=>n+p.cents,0),cents);assert.deepEqual(shares,core.split(cents,['a','b','c'],mode,values,['a','b','c']));
  }
 }
 assert.deepEqual(core.split(100,['a','b'],'amount',{a:70,b:30}),[{personId:'a',cents:70},{personId:'b',cents:30}]);
 assert.throws(()=>core.split(100,['a','b'],'percent',{a:50,b:50}));assert.throws(()=>core.split(100,['a'],'shares',{a:0}));
});
test('multiple payers, partial participation, refunds and settlements sum to zero exactly',()=>{
 const l=ledger();l.entries=[entry({participants:['a','b','c','d'],payers:[{member:'a',amount:6000},{member:'d',amount:4001}]})];
 l.entries.push(entry({id:'r',type:'refund',amountMinor:500,baseCents:500,originalId:'e',shares:undefined}));
 const s=core.summary(l);assert.equal(s.people.d.paid,4001);assert.equal(Object.values(s.people).reduce((n,p)=>n+p.balance,0),0);
 l.transfers=s.settlements.map((t,i)=>({...t,id:'t'+i,type:'settlement',date:'2026-10-02'}));assert(Object.values(core.summary(l).people).every(p=>p.balance===0));
});
test('greedy settlement picks current largest balances and ties follow member order',()=>{
 const l=ledger();l.entries=[entry({baseCents:10000,amountMinor:10000,shares:[{personId:'b',cents:1000},{personId:'c',cents:6000},{personId:'d',cents:3000}]})];
 assert.equal(core.summary(l).settlements[0].from,'c');
});
test('new financial fields reject mismatched participants or payer totals and never accept image payloads as money',()=>{
 const l=ledger();for(const extra of [{participants:['a']},{payers:[{member:'a',amount:10000}]},{payers:[{member:'z',amount:10001}]},{payer:'b'},{splitMode:'fake'},{splitValues:{a:0.1}}]){l.entries=[entry(extra)];assert.equal(core.valid(l),false);}
});
test('journey groups read dates and place names from route data, with exact daily subtotals',()=>{
 const route={year:2026,days:[{d:'10/2 周五',t:'雷市'},{d:'10/3 周六',t:'黄金圈'}]};
 const groups=core.groupEntries([entry({id:'early',date:'2026-09-20'}),entry({id:'rent',date:'2026-10-02',dateEnd:'2026-10-03'}),entry({id:'later',date:'2026-11-01'})],route);
 assert.deepEqual(groups.map(g=>g.title),['行前准备','10/2 第1天 · 雷市','10/3 第2天 · 黄金圈','行程结束后']);assert.equal(groups.reduce((n,g)=>n+g.total,0),30003);
});
test('whole-entry merge keeps new split and payer fields, settlement additions and tombstones',()=>{
 const base=ledger(),local=structuredClone(base),remote=structuredClone(base);
 local.entries.push(entry({participants:['a','b','c','d'],payers:[{member:'a',amount:6000},{member:'d',amount:4001}],splitMode:'equal',note:'local'}));
 local.transfers.push({id:'t',type:'settlement',from:'b',to:'a',cents:2500,date:'2026-10-02'});remote.entries.push(entry({id:'other'}));
 const merged=merger.merge(base,local,remote,core.validate);assert.equal(merged.conflicts.length,0);assert.deepEqual(merged.ledger.entries.find(e=>e.id==='e'),local.entries[0]);assert.deepEqual(merged.ledger.transfers,local.transfers);
 const deleted=core.markDeleted(merged.ledger,'t',true,'transfers');const replay=merger.merge(merged.ledger,deleted,merged.ledger,core.validate);assert.equal(replay.ledger.transfers[0].deleted,true);
});


test('pool contributions, expenses, refund and actual keeper handover conserve balances and settle to zero',()=>{
 let l=ledger();l.poolKeeperId='a';l.transfers=[{id:'ta',type:'pool_topup',from:'a',to:'a',cents:10000,date:'2026-10-02'},{id:'tb',type:'pool_topup',from:'b',to:'a',cents:10000,date:'2026-10-02'}];
 l.entries=[entry({baseCents:10000,amountMinor:10000,fromPool:true,shares:core.equalShares(10000,['a','b'])})];assert.deepEqual(core.poolSummary(l),{topups:20000,spent:10000,balance:10000});assert.equal(core.summary(l).people.a.balance,-5000);assert.equal(core.summary(l).people.b.balance,5000);
 l=core.changePoolKeeper(l,'b','move','2026-10-03');assert.equal(l.transfers.at(-1).cents,10000);assert.equal(l.transfers.at(-1).poolMove,true);assert.equal(core.poolSummary(l).balance,10000);
 l.entries.push(entry({id:'ref',type:'refund',originalId:'e',baseCents:1000,amountMinor:1000}));assert.equal(core.poolSummary(l).balance,11000);const s=core.summary(l);assert.equal(Object.values(s.people).reduce((n,p)=>n+p.balance,0),0);l.transfers.push(...s.settlements.map((t,i)=>({...t,type:'settlement',id:'settle'+i,date:'2026-10-04'})));assert(Object.values(core.summary(l).people).every(p=>p.balance===0));
});
test('CSV preserves BOM, Chinese, escaping, foreign minor units, shares and transfer types',()=>{
 const l=ledger();l.entries=[entry({title:'酒店,"两晚"\n雷市',note:'=HYPERLINK("test")',currency:'ISK',amountMinor:10000,rateMicros:52000,baseCents:52000,shares:core.equalShares(52000,['a','b','c','d'])})];l.transfers=[{id:'t',type:'pool_topup',from:'b',to:'a',cents:999,date:'2026-10-02'}];const csv=core.exportCsv(l,{year:2026,days:[{d:'10/2',t:'雷市'}]});assert(csv.detail.startsWith('\uFEFF'));assert(csv.summary.startsWith('\uFEFF'));assert(csv.detail.includes('酒店,""两晚""\n雷市'));assert(csv.detail.includes('"ISK","10000","0.052000","520.00"'));assert(csv.detail.includes("'="));assert(csv.detail.includes('pool_topup'));assert(csv.detail.includes('a分摊（CNY）'));assert(csv.summary.includes('净额（CNY）'));assert(csv.detail.includes('10/2 第1天 · 雷市'));
});
test('country currency inference uses public trip dates and timezone, otherwise CNY',()=>{
 const routes=[{year:2026,timezone:'Atlantic/Reykjavik',days:[{d:'10/2'}]},{year:2026,timezone:'Europe/Brussels',days:[{d:'10/9'}]}];assert.equal(core.currencyForDate(routes,'2026-10-02'),'ISK');assert.equal(core.currencyForDate(routes,'2026-10-09'),'EUR');assert.equal(core.currencyForDate(routes,'2026-09-20'),'CNY');
});
test('pool metadata and new record types merge without losing concurrent expenses',()=>{
 const b=ledger(),l=structuredClone(b),r=structuredClone(b);l.poolKeeperId='a';l.categoryBudgets={'超市':10000};l.transfers=[{id:'top',type:'pool_topup',from:'b',to:'a',cents:5000,date:'2026-10-02'}];r.entries=[entry()];const m=merger.merge(b,l,r,core.validate);assert.equal(m.conflicts.length,0);assert.equal(m.ledger.poolKeeperId,'a');assert.equal(m.ledger.categoryBudgets['超市'],10000);assert.equal(m.ledger.transfers[0].type,'pool_topup');assert.equal(m.ledger.entries.length,1);
});


test('small successive refunds allocate deltas matching aggregate net amounts',()=>{
 const l=ledger();l.entries=[entry({amountMinor:100,baseCents:100,shares:core.equalShares(100,['a','b','c','d'])}),entry({id:'r1',type:'refund',originalId:'e',amountMinor:1,baseCents:1}),entry({id:'r2',type:'refund',originalId:'e',amountMinor:1,baseCents:1})];const parts=l.entries.slice(1).map(e=>core.refundShares(l,e));for(let i=0;i<4;i++)assert.equal(parts[0][i].cents+parts[1][i].cents,core.proportional(2,l.entries[0].shares)[i].cents);assert.equal(parts[0].reduce((n,p)=>n+p.cents,0),1);
});
test('concurrent keeper changes do not invent two cash handovers and preserve both budget edits',()=>{
 const b=ledger();b.poolKeeperId='a';b.transfers=[{id:'t',type:'pool_topup',from:'b',to:'a',cents:10000,date:'2026-10-02'}];const l=core.changePoolKeeper(b,'b','move-b','2026-10-03'),r=core.changePoolKeeper(b,'c','move-c','2026-10-03');l.categoryBudgets={'餐饮':1000};r.categoryBudgets={'超市':2000};const m=merger.merge(b,l,r,core.validate);assert.equal(m.ledger.poolKeeperId,'c');assert(!m.ledger.transfers.some(t=>t.id==='move-b'));assert(m.conflicts.some(c=>c.id==='move-b'));assert.deepEqual(m.ledger.categoryBudgets,{'餐饮':1000,'超市':2000});assert.equal(Object.values(core.summary(m.ledger).people).reduce((n,p)=>n+p.balance,0),0);
});
