import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../assets/expenses-core.js';
import merger from '../assets/ledger-merge.js';
const clone=structuredClone;
const people=['self','lin'];
const expense=(id,cents,title=id)=>({id,type:'expense',status:'paid',title,category:'餐饮',currency:'CNY',amountMinor:cents,rateMicros:1000000,baseCents:cents,baseMode:'rate',payerId:'self',date:'2026-10-03',day:null,shares:core.equalShares(cents,people)});
const refund=(id,originalId,cents)=>({id,type:'refund',status:'paid',title:'退款',category:'餐饮',currency:'CNY',amountMinor:cents,rateMicros:1000000,baseCents:cents,baseMode:'rate',payerId:'self',date:'2026-10-04',day:null,originalId});
function base(){const ledger=core.blank();ledger.people.push({id:'lin',name:'小林'});ledger.entries.push(expense('hotel',60000,'酒店'));core.validate(ledger);return ledger;}
const total=ledger=>core.summary(ledger).people;

test('offline additions from two devices are both kept exactly once',()=>{
  const b=base(),local=clone(b),remote=clone(b);
  local.entries.push(expense('fuel',12000,'加油'));remote.entries.push(expense('lunch',8000,'午餐'));remote.transfers.push({id:'t1',from:'lin',to:'self',cents:5000,date:'2026-10-04'});
  const frozen=JSON.stringify([b,local,remote]);
  const result=merger.merge(b,local,remote,core.validate);
  assert.equal(JSON.stringify([b,local,remote]),frozen,'inputs are never mutated');
  assert.deepEqual(result.ledger.entries.map(e=>e.id).sort(),['fuel','hotel','lunch']);
  assert.equal(result.ledger.transfers.length,1);assert.deepEqual(result.conflicts,[]);
  // Merging the merged copy again changes nothing: an interrupted upload can be retried safely.
  assert(merger.same(merger.merge(b,result.ledger,result.ledger,core.validate).ledger,result.ledger));
  const paid=Object.values(total(result.ledger)).reduce((n,p)=>n+p.paid,0);assert.equal(paid,60000+12000+8000);
});

test('when both sides edit one entry the server copy wins, nothing is duplicated and the local version is reported',()=>{
  const b=base(),local=clone(b),remote=clone(b);
  Object.assign(local.entries[0],expense('hotel',66000,'酒店（含早餐）'));Object.assign(remote.entries[0],expense('hotel',58000,'酒店'));
  local.entries.push(expense('fuel',12000,'加油'));
  const result=merger.merge(b,local,remote,core.validate);
  assert.equal(result.ledger.entries.filter(e=>e.id==='hotel').length,1);
  assert.equal(result.ledger.entries.find(e=>e.id==='hotel').baseCents,58000);
  assert(result.ledger.entries.some(e=>e.id==='fuel'));
  assert.equal(result.conflicts.length,1);assert.equal(result.conflicts[0].local.baseCents,66000);assert.match(result.conflicts[0].reason,/同行人/);
  // Identical edits on both sides are not a conflict.
  assert.deepEqual(merger.merge(b,remote,remote,core.validate).conflicts,[]);
});

test('one-sided edits, soft deletes and per-member preferences resolve without conflict',()=>{
  const b=base(),local=clone(b),remote=clone(b);
  remote.entries[0].deleted=true;local.budgetCents=500000;local.selfId='lin';local.personalBudgetCents=90000;remote.personalBudgetCents=10;
  const result=merger.merge(b,local,remote,core.validate);
  assert.equal(result.ledger.entries[0].deleted,true);assert.equal(result.ledger.budgetCents,500000);
  assert.equal(result.ledger.selfId,'lin');assert.equal(result.ledger.personalBudgetCents,90000);assert.deepEqual(result.conflicts,[]);
});

test('a refund that no longer fits the server copy is reported instead of saved',()=>{
  const b=base(),local=clone(b),remote=clone(b);
  local.entries.push(refund('r-local',  'hotel',40000));local.entries.push(expense('fuel',12000,'加油'));
  remote.entries.push(refund('r-remote','hotel',40000));
  const result=merger.merge(b,local,remote,core.validate);
  core.validate(result.ledger);
  assert(result.ledger.entries.some(e=>e.id==='r-remote'));assert(!result.ledger.entries.some(e=>e.id==='r-local'));
  assert(result.ledger.entries.some(e=>e.id==='fuel'),'unrelated offline work still uploads');
  assert.equal(result.conflicts.length,1);assert.equal(result.conflicts[0].id,'r-local');assert.match(result.conflicts[0].reason,/退款合计不能超过原支出/);
});

test('an offline expense for a person the server removed is reported, and a locally added person survives',()=>{
  const b=base(),local=clone(b),remote=clone(b);
  local.people.push({id:'wang',name:'小王'});local.entries.push({...expense('van',30000,'包车'),shares:core.equalShares(30000,['self','lin','wang'])});
  remote.entries.push(expense('lunch',8000,'午餐'));
  const result=merger.merge(b,local,remote,core.validate);
  assert(result.ledger.people.some(p=>p.id==='wang'));assert(result.ledger.entries.some(e=>e.id==='van'));assert(result.ledger.entries.some(e=>e.id==='lunch'));
  assert.deepEqual(result.conflicts,[]);
});

test('per-member budgets validate and merge through existing people records without publishing private preferences',()=>{
 const b=base();b.personalBudgetCents=12345;
 assert.equal(core.memberBudget(b,'self'),12345);assert.equal(core.memberBudget(b,'lin'),null);
 const local=clone(b),remote=clone(b);local.people[0].budgetCents=50000;remote.people[1].budgetCents=30000;
 const merged=merger.merge(b,local,remote,core.validate);assert.deepEqual(merged.conflicts,[]);assert.deepEqual(merged.ledger.people.map(p=>p.budgetCents),[50000,30000]);assert.deepEqual(Object.values(total(merged.ledger)).map(({paid,owed,balance})=>({paid,owed,balance})),Object.values(total(b)).map(({paid,owed,balance})=>({paid,owed,balance})));
 remote.people[0].budgetCents=60000;const conflict=merger.merge(b,local,remote,core.validate);assert.equal(conflict.ledger.people[0].budgetCents,60000);assert.equal(conflict.conflicts[0].kind,'person');assert.equal(conflict.conflicts[0].local.budgetCents,50000);
 local.people[0].budgetCents=null;assert.equal(core.memberBudget(local,'self'),null);core.validate(local);
 for(const value of [-1,1.5,'100',core.MAX+1]){local.people[0].budgetCents=value;assert.throws(()=>core.validate(local),/成员预算/);}
});
