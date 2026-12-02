import {authorizedRoutes} from './authorized-routes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {webcrypto} from 'node:crypto';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
async function setup(storage={},page='plan/#expenses'){
  const html=await read('dist/'+(page.startsWith('expenses/')?'expenses':'plan')+'/index.html');const dom=new JSDOM(html,{url:'https://travel.test/'+page,runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window;const errors=[];
  Object.defineProperty(w,'crypto',{value:webcrypto});w.TextEncoder=TextEncoder;w.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){if(!this.open)return;this.open=false;w.setTimeout(()=>this.dispatchEvent(new w.Event('close')),0);};
  w.addEventListener('error',e=>errors.push(e.error));for(const [key,value] of Object.entries(storage))w.localStorage.setItem(key,value);
  w.eval(await read('assets/expenses-core.js'));for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);w.TRAVEL_PUBLIC_ROUTES=authorizedRoutes();w.eval(await read('assets/expenses.js'));
  const get=id=>w.document.getElementById(id);const action=(name,scope=w.document)=>{const b=scope.querySelector('[data-action="'+name+'"]');assert(b,'Missing action '+name);b.click();};
  const set=(id,value)=>{get(id).value=value;get(id).dispatchEvent(new w.Event('input',{bubbles:true}));};
  const change=(id,value)=>{if(get(id)?.classList.contains('ex-filter-options')){[...get(id).querySelectorAll('button')].find(n=>n.dataset.value===value).click();return;}get(id).value=value;get(id).dispatchEvent(new w.Event('change',{bubbles:true}));};
  const submit=async()=>{get('ex-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,1));};
  return {dom,w,get,action,set,change,submit,errors};
}

const view=(ui,value)=>ui.w.document.querySelector('[data-action="view"][data-view="'+value+'"]').click();
const uiMoney=c=>'¥'+(c/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
test('visible top purposes expand and filter without losing the unfinished bill',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','快捷用途');await submit();action('add');
  assert.equal(get('ex-form-content').querySelector('.ex-entry-layout').firstElementChild.getAttribute('aria-label'),'常用用途');
  assert.equal(get('ex-entry-category').type,'hidden');assert.equal(get('ex-form-content').querySelector('.ex-category-grid'),null);assert.equal(w.document.querySelector('[data-action="purpose-group"][data-group="交通"]'),null);assert.equal(get('ex-purpose-grid').children.length,8);assert.equal(get('ex-purpose-grid').querySelectorAll('svg').length,8);
  assert.equal(w.document.activeElement.dataset.action,'purpose-use');set('ex-entry-amount','321');action('purpose-expand');
  assert.equal(get('ex-purpose-grid').children.length,18);assert.equal(get('ex-form-content').querySelector('.ex-templates'),null);assert.equal([...get('ex-purpose-grid').querySelectorAll('button')].filter(b=>b.textContent==='加油').length,1);assert.equal(get('ex-purpose-more').getAttribute('aria-expanded'),'true');
  const dinner=[...get('ex-purpose-grid').querySelectorAll('button')].find(b=>b.textContent==='晚餐');dinner.click();
  assert.equal(get('ex-entry-title').value,'晚餐');assert.equal(get('ex-entry-amount').value,'321');assert.equal(w.document.activeElement.id,'ex-entry-amount');
  assert.equal(w.document.querySelector('[data-action="purpose-group"][data-group="餐饮"]').getAttribute('aria-pressed'),'true');
  w.document.querySelector('[data-action="purpose-group"][data-group="住宿"]').click();assert.equal(get('ex-purpose-grid').children.length,2);assert.equal(get('ex-entry-title').value,'晚餐');assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('top category controls custom bills and preserves legacy categories on unchanged edits',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
 const group=c=>w.document.querySelector('[data-action="purpose-group"][data-group="'+c+'"]').click();
 try{
  action('new-ledger');set('ex-new-title','分类测试');await submit();action('add');group('通讯');
  set('ex-entry-title','漫游套餐');set('ex-entry-amount','99');group('');
  assert.equal(get('ex-entry-category').value,'通讯');await submit();
  assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].category,'通讯');
  action('add');group('交通/加油');const plane=[...get('ex-purpose-grid').querySelectorAll('button')].find(b=>b.textContent==='机票');assert(plane);plane.click();set('ex-entry-amount','200');await submit();
  const bill=w.travelSyncBridge.getRecords()[0].ledger.entries.find(e=>e.title==='机票');assert.equal(bill.category,'交通');
  w.document.querySelector('[data-action="edit"][data-id="'+bill.id+'"]').click();
  assert.equal(get('ex-entry-category').value,'交通');assert.equal(get('ex-purpose-category-status').textContent,'已选：机票');
  set('ex-entry-amount','201');await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries.find(e=>e.id===bill.id).category,'交通');assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('entry copy shows live shares, quiet FX and a simple paid expense form',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,change,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','清晰记账');await submit();action('settings');
  for(const name of ['甲','乙','丙']){action('add-person');const fields=w.document.querySelectorAll('[data-name]');fields[fields.length-1].value=name;}
  await submit();action('add');
  assert.equal(get('ex-entry-payer').selectedOptions[0].textContent,'我');assert.equal(get('ex-from-pool'),null);assert(!get('ex-entry-payer').querySelector('[data-pool]'));
  assert.equal(get('ex-shares').querySelector('.ex-avatar'),null);assert.equal(get('ex-entry-more'),null);assert.equal(get('ex-entry-status'),null);assert.equal(get('ex-receipt-file'),null);
  assert.equal(get('ex-converted').hidden,true);assert(!get('ex-form-content').textContent.includes('录入时间由'));
  set('ex-entry-amount','190');assert.equal(get('ex-split-hint').textContent,'每人 ¥47.50');assert(get('ex-converted').hidden);
  set('ex-entry-amount','190.01');assert.equal(get('ex-split-hint').textContent,'我 ¥47.51，甲 ¥47.50，乙 ¥47.50，丙 ¥47.50');
  action('only-self');assert.equal(get('ex-split-hint').textContent,'每人 ¥190.01');action('all-people');
  change('ex-entry-currency','ISK');set('ex-entry-rate','0.052');set('ex-entry-amount','12000');assert.equal(get('ex-converted').hidden,false);assert.equal(get('ex-converted').textContent,'≈ ¥624.00');assert.equal(get('ex-split-hint').textContent,'每人 ¥156.00');
  set('ex-entry-amount','');assert(get('ex-converted').hidden);assert.equal(get('ex-split-hint').textContent,'4 人参与');
  change('ex-entry-currency','CNY');set('ex-entry-amount','190');set('ex-entry-title','晚餐');await submit();
  assert.equal(get('ex-error').textContent,'');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].status,'paid');assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('purpose is chosen only at the top and notes remain editable without renaming old bills',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','只选一次用途');await submit();action('add');
  assert.equal(get('ex-entry-title').type,'hidden');assert.equal(get('ex-entry-title').closest('label'),null);set('ex-entry-amount','80');
  await submit();assert.equal(get('ex-error').textContent,'请先在顶部选择用途或分类');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries.length,0);
  action('purpose-use');set('ex-entry-note','靠近机场');await submit();let bill=w.travelSyncBridge.getRecords()[0].ledger.entries[0];assert.equal(bill.title,'酒店');assert.equal(bill.note,'靠近机场');
  action('add');w.document.querySelector('[data-action="purpose-group"][data-group="通讯"]').click();set('ex-entry-amount','25');set('ex-entry-note','机场买的电话卡');await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[1].title,'通讯');
  const records=w.travelSyncBridge.getRecords();records[0].ledger.entries[0].title='以前填写的酒店名称';w.travelSyncBridge.replaceRecords(records);
  w.document.querySelector('[data-action="edit"][data-id="'+bill.id+'"]').click();assert.equal(get('ex-purpose-category-status').textContent,'已选：以前填写的酒店名称');set('ex-entry-note','更改备注');await submit();bill=w.travelSyncBridge.getRecords()[0].ledger.entries[0];assert.equal(bill.title,'以前填写的酒店名称');assert.equal(bill.note,'更改备注');assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('calendar selects a leap-day range, validates endpoints and keeps original creation time on single-day edits',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,change,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','跨月日期');await submit();action('add');action('purpose-use');set('ex-entry-amount','300');
  get('ex-date-start-button').click();change('ex-calendar-year','2028');change('ex-calendar-month','1');
  w.document.querySelector('[data-action="calendar-day"][data-date="2028-02-28"]').click();assert(get('ex-calendar').hidden);
  w.document.querySelector('[data-action="date-mode"][data-mode="range"]').click();
  w.document.querySelector('[data-date="2028-02-28"]').click();assert(w.document.querySelector('[data-date="2028-02-27"]').disabled);assert(!w.document.querySelector('[data-date="2028-02-29"]').disabled);
  action('calendar-month',get('ex-calendar').querySelector('.ex-calendar-head')); // previous month
  assert.equal(get('ex-calendar-month').value,'0');change('ex-calendar-month','2');w.document.querySelector('[data-date="2028-03-01"]').click();
  assert.equal(get('ex-date-summary').textContent,'共 3 天');assert.equal(get('ex-entry-date').value,'2028-02-28');assert.equal(get('ex-entry-date-end').value,'2028-03-01');
  await submit();const first=w.travelSyncBridge.getRecords()[0].ledger.entries[0];assert.equal(first.baseCents,30000);assert(first.createdAt);assert.equal(w.TravelExpenses.entryDates(first).length,3);
  action('edit');get('ex-date-start-button').click();w.document.querySelector('[data-date="2028-02-29"]').click();assert.equal(get('ex-date-end-button').getAttribute('aria-expanded'),'true');
  w.document.querySelector('[data-action="date-mode"][data-mode="single"]').click();assert(get('ex-calendar').hidden);assert(get('ex-entry-date-end').disabled);await submit();
  const edited=w.travelSyncBridge.getRecords()[0].ledger.entries[0];assert.equal(edited.date,'2028-02-29');assert.equal(edited.dateEnd,undefined);assert.equal(edited.createdAt,first.createdAt);assert.equal(edited.baseCents,first.baseCents);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('calendar keyboard navigation crosses months, Escape returns focus and an incomplete range cannot save',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,change,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','键盘日期');await submit();action('add');action('purpose-use');set('ex-entry-amount','20');set('ex-entry-date','2026-12-31');get('ex-date-start-button').click();
  w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));assert.equal(w.document.activeElement.dataset.date,'2027-01-01');
  w.document.activeElement.click();assert.equal(get('ex-entry-date').value,'2027-01-01');
  get('ex-date-start-button').click();w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert(get('ex-calendar').hidden);assert(get('ex-dialog').open);assert.equal(w.document.activeElement.id,'ex-date-start-button');
  w.document.querySelector('[data-mode="range"][data-action="date-mode"]').click();w.document.querySelector('[data-date="2027-01-01"]').click();change('ex-calendar-year','2028');change('ex-calendar-month','0');assert(w.document.querySelector('[data-date="2028-01-02"]').disabled);
  await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries.length,0);assert.match(get('ex-error').textContent,/日期/);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});
function seedLedger(ui,count=1){
 const {w}=ui,id=w.travelSyncBridge.createLedger('密集流水验收'),records=w.travelSyncBridge.getRecords(),l=records.find(r=>r.id===id).ledger;
 l.people=[{id:'self',name:'我'},{id:'b',name:'乙'},{id:'c',name:'丙'},{id:'d',name:'丁'}];l.personalBudgetCents=500000;
 l.entries=Array.from({length:count},(_,i)=>({id:'bill-'+i,type:'expense',title:'住宿 '+i,status:'paid',category:'住宿',currency:'CNY',amountMinor:10001,rateMicros:1000000,baseCents:10001,baseMode:'rate',payerId:i%2?'b':'self',shares:w.TravelExpenses.equalShares(10001,['self','b','c','d']),date:'2026-10-02',dateEnd:'2026-10-08',day:null,createdAt:new Date(Date.UTC(2026,8,1,0,i)).toISOString()}));
 w.travelSyncBridge.replaceRecords(records);w.dispatchEvent(new w.CustomEvent('travel-expense-open',{detail:id}));return id;
}

test('compact stream filters combine scope and details and reset without changing bills or search',async()=>{
 const ui=await setup({},'expenses/');const {w,get,set,change,action}=ui;
 try{
  seedLedger(ui,2);const records=w.travelSyncBridge.getRecords();records[0].ledger.entries[1].shares=[{personId:'b',cents:10001}];w.travelSyncBridge.replaceRecords(records);
  const before=JSON.stringify(w.travelSyncBridge.getRecords());
  const scope=value=>w.document.querySelector('[data-action="scope-filter"][data-scope="'+value+'"]').click();
  const summary=()=>get('ex-content').querySelector('[data-action="toggle-filters"]');
  assert.match(summary().textContent,/^筛选/);assert.equal(get('ex-content').querySelectorAll('.ex-filter-scope button').length,2);
  set('ex-search','住宿');scope('mine');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);assert.equal(w.document.activeElement.dataset.scope,'mine');
  change('ex-category-filter','住宿');change('ex-person-filter','self');assert.match(summary().textContent,/^筛选 · 2/);assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);
  action('reset-filters');assert.match(summary().textContent,/^筛选/);assert.equal(get('ex-search').value,'住宿');assert.equal(get('ex-content').querySelector('[data-scope="mine"]').getAttribute('aria-pressed'),'true');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);assert.equal(w.document.activeElement,summary());
  scope('all');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,2);assert.equal(get('ex-content').querySelector('[data-scope="unsettled"]'),null);assert.equal(get('ex-date-filter'),null);assert.equal(get('ex-filter'),null);
  assert.equal(JSON.stringify(w.travelSyncBridge.getRecords()),before);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('ledger-first navigation never writes records; member cards match net shares including refunds',async()=>{
 const ui=await setup({},'expenses/');const {w,get}=ui;
 try{
  const id=seedLedger(ui,2),records=w.travelSyncBridge.getRecords(),l=records.find(r=>r.id===id).ledger;
  l.entries.push({id:'refund-a',type:'refund',title:'住宿退款',status:'paid',category:'住宿',currency:'CNY',amountMinor:3,rateMicros:1000000,baseCents:3,baseMode:'rate',payerId:'self',originalId:'bill-0',date:'2026-10-09',day:null});
  w.travelSyncBridge.replaceRecords(records);const before=JSON.stringify(w.travelSyncBridge.getRecords()),summary=w.TravelExpenses.summary(l);
  assert.equal(get('travel-expenses').dataset.ledgerView,'overview');assert(get('ex-members').hidden);assert(!get('ex-content').querySelector('.ex-personal-board'));assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,3);
  view(ui,'board');assert.equal(get('ex-content').querySelector('.ex-personal-amount').textContent,uiMoney(summary.people.self.owed));assert.equal(get('ex-content').querySelector('.ex-category-card strong').textContent,uiMoney(summary.people.self.owed));assert(get('ex-content').querySelector('.ex-budget-ring'));
  w.document.querySelector('[data-action="board-person"][data-person-id="b"]').click();assert.equal(get('ex-content').querySelector('.ex-personal-amount').textContent,uiMoney(summary.people.b.owed));assert.equal(get('ex-content').querySelector('.ex-budget-ring'),null);assert.match(get('ex-content').textContent,/该成员尚未设置预算/);
  ui.action('board-category');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,3);assert.match(get('ex-content').textContent,/乙摊/);ui.action('board-categories');
  view(ui,'settlement');assert(get('ex-content').querySelector('.ex-settlement'));assert.equal(get('ex-content').querySelectorAll('.ex-personal-board').length,0);view(ui,'overview');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,3);
  assert.equal(JSON.stringify(w.travelSyncBridge.getRecords()),before);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('team dashboard matches ledger totals and members, drills into details without writing records',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action}=ui;
 try{
  const id=seedLedger(ui,4),records=w.travelSyncBridge.getRecords(),l=records.find(r=>r.id===id).ledger;
  l.budgetCents=100000;l.entries[2].status='planned';l.entries[3].deleted=true;
  l.entries[1].payers=[{member:'b',amount:6000},{member:'c',amount:4001}];
  l.entries.push({id:'team-refund',type:'refund',title:'退款',status:'paid',category:'住宿',currency:'CNY',amountMinor:3,rateMicros:1000000,baseCents:3,baseMode:'rate',payerId:'self',originalId:'bill-0',date:'2026-10-09',day:null});
  l.poolKeeperId='b';l.transfers=[{id:'team-pool',type:'pool_topup',from:'self',to:'b',cents:1000,date:'2026-10-01'},{id:'team-settle',type:'settlement',from:'d',to:'self',cents:100,date:'2026-10-09'}];
  w.travelSyncBridge.replaceRecords(records);const before=JSON.stringify(w.travelSyncBridge.getRecords()),sum=w.TravelExpenses.summary(l);
  ui.set('ex-search','nothing');view(ui,'team');assert(get('ex-members').hidden);assert.equal(get('ex-content').querySelector('.ex-team-total').textContent,uiMoney(sum.paid));
  assert.equal(get('ex-content').querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),'20');assert.match(get('ex-content').textContent,/计划支出¥100.01/);
  for(const p of l.people){const card=get('ex-content').querySelector('[data-action="team-person"][data-person-id="'+p.id+'"]');assert.equal(card.querySelector('[data-team-spent]').textContent,uiMoney(sum.people[p.id].owed));const budget=w.TravelExpenses.memberBudget(l,p.id);assert.equal(card.querySelector('[data-team-remaining]').textContent,budget===null?'—':uiMoney(Math.abs(budget-sum.people[p.id].owed)));assert(!/待收回|待补付|已付|应摊/.test(card.textContent));}
  action('team-category');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,3);action('team-categories');
  get('ex-content').querySelector('[data-action="team-person"][data-person-id="b"]').click();assert.equal(get('travel-expenses').dataset.ledgerView,'board');assert.equal(get('ex-content').querySelector('.ex-personal-amount').textContent,uiMoney(sum.people.b.owed));
  view(ui,'team');view(ui,'settlement');assert(get('ex-content').querySelector('.ex-settlement'));view(ui,'overview');assert.equal(get('ex-search').value,'nothing');assert.equal(JSON.stringify(w.travelSyncBridge.getRecords()),before);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('team dashboard handles empty, unset and zero budgets and escapes member names',async()=>{
 const ui=await setup({},'expenses/');const {w,get}=ui;
 try{
  const id=seedLedger(ui,0),records=w.travelSyncBridge.getRecords(),l=records.find(r=>r.id===id).ledger;l.people[1].name='<img src=x onerror=alert(1)>';w.travelSyncBridge.replaceRecords(records);view(ui,'team');
  assert.match(get('ex-content').textContent,/尚未设置团队预算/);assert.match(get('ex-content').textContent,/还没有实际消费/);assert.equal(get('ex-content').querySelector('img'),null);assert.equal(get('ex-content').querySelector('.ex-team-total').textContent,'¥0.00');
  l.budgetCents=0;w.travelSyncBridge.replaceRecords(records);assert.match(get('ex-content').textContent,/预算还剩 ¥0.00/);assert(!get('ex-content').textContent.includes('NaN'));assert(!get('ex-content').textContent.includes('Infinity'));assert.equal(get('ex-content').querySelector('[role="progressbar"]'),null);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('hundreds of date-spanning bills render once, newest first, with bounded loading and retained search',async()=>{
 const ui=await setup({},'expenses/');const {w,get}=ui;
 try{
  seedLedger(ui,105);const ids=()=>[...get('ex-content').querySelectorAll('.ex-entry')].map(e=>e.dataset.entryId);
  assert.equal(ids().length,30);assert.equal(new Set(ids()).size,30);assert.equal(ids()[0],'bill-104');ui.action('more-entries');assert.equal(ids().length,60);
  ui.set('ex-search','住宿 1');assert.equal(ids().length,16);const filtered=ids();view(ui,'board');view(ui,'overview');assert.equal(get('ex-search').value,'住宿 1');assert.deepEqual(ids(),filtered);
  ui.set('ex-search','');assert.equal(ids().length,30);ui.change('ex-category-filter','住宿');assert.equal(ids().length,30);assert.equal(new Set(ids()).size,30);
  assert.equal(get('ex-date-filter'),null);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('member dashboard distinguishes planned spending, absent budgets and zero budget overspend',async()=>{
 const ui=await setup({},'expenses/');const {w,get}=ui;
 try{
  const id=seedLedger(ui,2),records=w.travelSyncBridge.getRecords(),l=records.find(r=>r.id===id).ledger;l.entries[1].status='planned';l.personalBudgetCents=0;w.travelSyncBridge.replaceRecords(records);view(ui,'board');
  assert.match(get('ex-content').textContent,/已超预算 ¥25.01/);assert.match(get('ex-content').textContent,/另有计划支出 ¥25.01/);assert.equal(get('ex-content').querySelector('.ex-personal-amount').textContent,'¥25.01');assert.equal(get('ex-content').querySelector('.ex-budget-ring'),null);assert(!get('ex-content').textContent.includes('Infinity'));
  l.personalBudgetCents=null;w.travelSyncBridge.replaceRecords(records);assert.match(get('ex-content').textContent,/尚未设置个人预算/);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('dashboard member names remain plain text in category transaction relationships',async()=>{
 const ui=await setup({},'expenses/');
 try{const id=seedLedger(ui),records=ui.w.travelSyncBridge.getRecords();records.find(r=>r.id===id).ledger.people[1].name='<img src=x onerror=alert(1)>';ui.w.travelSyncBridge.replaceRecords(records);view(ui,'board');ui.w.document.querySelector('[data-person-id="b"]').click();ui.action('board-category');assert.equal(ui.get('ex-content').querySelector('img'),null);assert.match(ui.get('ex-content').textContent,/<img src=x onerror=alert\(1\)>摊/);assert.deepEqual(ui.errors,[]);}finally{ui.w.close();}
});

test('expense attribution is editable while automatic recording time survives editing and reload',async()=>{
  const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
  try{
    action('new-ledger');set('ex-new-title','日期测试');await submit();action('add');
    assert.equal(get('ex-expense-dates').getAttribute('aria-label'),'费用发生时间');assert.equal(get('ex-entry-date').type,'hidden');
    assert.doesNotMatch(get('ex-form-content').textContent,/首次保存时自动记录/);
    assert.equal(get('ex-form-content').querySelectorAll('input[type="date"]').length,0);
    set('ex-entry-title','提前预订酒店');set('ex-entry-amount','500');set('ex-entry-date','2026-10-03');
    const before=Date.now();await submit();const record=w.travelSyncBridge.getRecords()[0],first=record.ledger.entries[0];
    assert.equal(first.date,'2026-10-03');assert(Date.parse(first.createdAt)>=before&&Date.parse(first.createdAt)<=Date.now());
    assert.match(get('ex-content').textContent,/消费日期：2026-10-03/);assert.match(get('ex-content').textContent,/录入时间：/);
    action('edit');set('ex-entry-date','2026-10-04');await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].createdAt,first.createdAt);
    const key='travel-routes-prototype-trips-v1';const reload=await setup({[key]:w.localStorage.getItem(key)},'expenses/?record='+record.id);
    try{const saved=reload.w.travelSyncBridge.getRecords()[0].ledger.entries[0];assert.equal(saved.createdAt,first.createdAt);assert.equal(saved.date,'2026-10-04');}finally{reload.dom.window.close();}
    const records=w.travelSyncBridge.getRecords();delete records[0].ledger.entries[0].createdAt;w.travelSyncBridge.replaceRecords(records);action('edit');await submit();
    assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].createdAt,undefined);assert.match(get('ex-content').textContent,/历史记录未留存/);assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});

test('stream member and two-level category filters combine, preserve refunds and reset between ledgers',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,change}=ui;
 try{
  seedLedger(ui,4);const records=w.travelSyncBridge.getRecords(),l=records[0].ledger;
  for(const [i,title,category] of [[0,'机票','交通'],[1,'机票','交通/加油'],[2,'租车','交通/加油'],[3,'<自定义>','住宿']])Object.assign(l.entries[i],{title,category});
  l.entries[1].shares=[{personId:'b',cents:10001}];
  l.entries.push({id:'refund-flight',type:'refund',title:'退票款',status:'paid',category:'交通',currency:'CNY',amountMinor:1000,rateMicros:1000000,baseCents:1000,baseMode:'rate',payerId:'self',originalId:'bill-0',date:'2026-10-09',day:null});
  w.travelSyncBridge.replaceRecords(records);const before=JSON.stringify(w.travelSyncBridge.getRecords());
  const ids=()=>[...get('ex-content').querySelectorAll('.ex-entry')].map(n=>n.dataset.entryId);
  const menu=()=>get('ex-filter-fields');assert(menu().hidden);action('toggle-filters');assert(!menu().hidden);
  assert.equal(get('ex-purpose-filter'),null);assert.equal([...get('ex-category-filter').querySelectorAll('button')].filter(o=>o.dataset.value==='交通').length,0);
  change('ex-category-filter','交通/加油');assert(!menu().hidden);assert.equal(w.document.activeElement.dataset.value,'交通/加油');
  assert.deepEqual([...get('ex-purpose-filter').querySelectorAll('button')].map(o=>o.dataset.value),['','机票','租车']);
  change('ex-purpose-filter','机票');assert.deepEqual(ids().sort(),['bill-0','bill-1','refund-flight']);assert.match(get('ex-content').querySelector('.ex-filter-result').textContent,/3 笔账目.*交通\/加油 \/ 机票/);assert.equal(get('ex-filter-fields').querySelectorAll('select').length,0);
  change('ex-person-filter','self');assert.deepEqual(ids().sort(),['bill-0','refund-flight']);assert.equal(get('ex-purpose-filter').querySelector('[aria-pressed=true]').dataset.value,'机票');
  view(ui,'board');view(ui,'overview');assert.equal(get('ex-purpose-filter').querySelector('[aria-pressed=true]').dataset.value,'机票');assert.equal(get('ex-person-filter').querySelector('[aria-pressed=true]').dataset.value,'self');
  change('ex-category-filter','住宿');assert.equal(get('ex-purpose-filter').querySelector('[aria-pressed=true]').dataset.value,'');change('ex-purpose-filter','<自定义>');assert.deepEqual(ids(),['bill-3']);assert.equal(get('ex-content').querySelector('自定义'),null);
  action('reset-filters');assert.equal(get('ex-purpose-filter'),null);assert.equal(ids().length,5);assert.equal(JSON.stringify(w.travelSyncBridge.getRecords()),before);
  change('ex-category-filter','交通/加油');change('ex-purpose-filter','机票');action('back');action('new-ledger');ui.set('ex-new-title','另一账本');await ui.submit();assert.equal(get('ex-category-filter').querySelector('[aria-pressed=true]').dataset.value,'');assert.equal(get('ex-purpose-filter'),null);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('ledger deletion requires confirmation, rejects stale records and persists without affecting other ledgers',async()=>{
  const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
  try{
    action('new-ledger');set('ex-new-title','要删除的账本');await submit();action('add');set('ex-entry-title','酒店');set('ex-entry-amount','600');await submit();action('back');
    const first=w.travelSyncBridge.getRecords()[0];const otherId=w.travelSyncBridge.createLedger('保留的账本');const other=w.travelSyncBridge.getRecords().find(r=>r.id===otherId);
    const remove=()=>w.document.querySelector('[data-action="delete-ledger"][data-id="'+first.id+'"]').click();
    remove();action('close');await new Promise(r=>setTimeout(r,5));assert.equal(w.travelSyncBridge.getRecords().length,2);
    remove();set('ex-delete-title','错误名称');await submit();assert.match(get('ex-error').textContent,/完整/);assert.equal(w.travelSyncBridge.getRecords().length,2);
    const records=w.travelSyncBridge.getRecords();records.find(r=>r.id===first.id).title='远端已改名';w.travelSyncBridge.replaceRecords(records);set('ex-delete-title',first.title);await submit();assert.match(get('ex-error').textContent,/已更新/);action('close');await new Promise(r=>setTimeout(r,5));
    remove();set('ex-delete-title','远端已改名');await submit();assert.equal(w.travelSyncBridge.getRecords().length,1);assert.deepEqual(w.travelSyncBridge.getRecords()[0],other);assert(!get('ex-content').textContent.includes('远端已改名'));
    const key='travel-routes-prototype-trips-v1';const reload=await setup({[key]:w.localStorage.getItem(key)},'expenses/');try{assert.equal(reload.w.travelSyncBridge.getRecords().length,1);assert.equal(reload.w.travelSyncBridge.getRecords()[0].id,otherId);}finally{reload.dom.window.close();}assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});

test('ledger rename works in detail and catalog, persists, and protects concurrent names',async()=>{
  const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
  try{
    action('new-ledger');set('ex-new-title','原账本');await submit();
    action('add');set('ex-entry-title','酒店');set('ex-entry-amount','600');await submit();
    const original=w.travelSyncBridge.getRecords()[0];let changes=0;w.addEventListener('travel-local-change',()=>changes++);
    action('rename-ledger');assert.equal(get('ex-rename-title').value,'原账本');set('ex-rename-title','  ');await submit();assert.match(get('ex-error').textContent,/名称/);
    set('ex-rename-title','京都假期');await submit();assert.equal(get('ex-title').textContent,'京都假期');assert(changes>0);
    action('back');action('rename-ledger',get('ex-content'));set('ex-rename-title','京都两人账本');await submit();assert(get('ex-content').textContent.includes('京都两人账本'));
    const saved=w.travelSyncBridge.getRecords()[0];assert.equal(saved.id,original.id);assert.equal(saved.customTitle,true);assert.deepEqual(saved.ledger,original.ledger);assert.deepEqual(saved.snapshot,original.snapshot);
    const key='travel-routes-prototype-trips-v1';const reload=await setup({[key]:w.localStorage.getItem(key)},'expenses/?record='+saved.id);try{assert.equal(reload.get('ex-title').textContent,'京都两人账本');}finally{reload.dom.window.close();}
    action('open-ledger');action('rename-ledger');set('ex-rename-title','本机草稿');const records=w.travelSyncBridge.getRecords();records[0].title='云端新名称';w.travelSyncBridge.replaceRecords(records);await submit();assert.match(get('ex-error').textContent,/其他设备更新/);assert.equal(get('ex-rename-title').value,'本机草稿');assert.equal(w.travelSyncBridge.getRecords()[0].title,'云端新名称');assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});

test('ledger UI creates, saves, splits, refunds, settles, reloads and isolates account data',async()=>{
  const ui=await setup();const {w,get,action,set,change,submit,errors}=ui;
  try{
    get('tr-new-ledger').click();assert.equal(get('travel-expenses').hidden,false);set('ex-new-title','京都秋日旅行');await submit();assert.equal(get('ex-title').textContent,'京都秋日旅行');assert.equal(w.travelSyncBridge.getRecords().length,1);
    action('settings');action('add-person');w.document.querySelectorAll('[data-name]')[1].value='小林';await submit();action('budgets');set('ex-personal-budget','5000');set('ex-budget','10000');await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.people.length,2);
    action('add');set('ex-entry-title','两晚酒店');set('ex-entry-amount','2000');change('ex-entry-category','住宿');await submit();assert.equal(get('ex-error').textContent,'');let l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.entries.length,1);assert.equal(l.entries[0].shares[0].cents,100000);
    action('add');set('ex-entry-title','我的咖啡');set('ex-entry-amount','35');action('only-self');await submit();l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.entries[1].shares.length,1);assert.equal(w.TravelExpenses.summary(l).people.self.owed,103500);
    action('add');set('ex-entry-title','车票');set('ex-entry-amount','100');await submit();l=w.travelSyncBridge.getRecords()[0].ledger;const plannedId=l.entries[2].id;
    w.document.querySelector('[data-action="edit"][data-id="'+plannedId+'"]').click();set('ex-entry-note','电子车票');await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries.length,3);
    action('refund');set('ex-entry-amount','20');await submit();assert.equal(get('ex-error').textContent,'');l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.entries.at(-1).type,'refund');
    w.document.querySelector('[data-action="view"][data-view="settlement"]').click();action('settle');await new Promise(resolve=>setTimeout(resolve,10));assert.equal(w.TravelExpenses.summary(w.travelSyncBridge.getRecords()[0].ledger).settlements.length,0);
    action('share');assert.equal(get('ex-share-preview'),null);assert.match(get('ex-notice').textContent,/请先登录/);
    const key='travel-routes-prototype-trips-v1';const saved=w.localStorage.getItem(key);assert(saved.includes('京都秋日旅行'));
    const second=await setup({[key]:saved});try{second.w.document.querySelector('#tr-saved-list button:last-of-type');const record=second.w.travelSyncBridge.getRecords()[0];second.w.dispatchEvent(new second.w.CustomEvent('travel-expense-open',{detail:record.id}));assert.equal(second.get('ex-title').textContent,'京都秋日旅行');assert.equal(second.w.TravelExpenses.summary(record.ledger).paid,211500);}finally{second.dom.window.close();}
    w.travelSyncBridge.switchAccount({id:'another-account',name:'另一个账号'});assert.equal(get('travel-expenses').hidden,true);assert.equal(w.travelSyncBridge.getRecords().length,0);w.travelSyncBridge.switchAccount(null);assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries.length,4);
    assert.deepEqual(errors,[]);
  }finally{ui.dom.window.close();}
});

test('manual split errors, deletion restore, fixed FX and stale form edits are handled in UI',async()=>{
  const ui=await setup();const {w,get,action,set,change,submit,errors}=ui;
  try{
    get('tr-new-ledger').click();set('ex-new-title','冰岛');await submit();action('add');set('ex-entry-title','温泉');change('ex-entry-currency','ISK');set('ex-entry-rate','0.052');set('ex-entry-amount','10000');await submit();let record=w.travelSyncBridge.getRecords()[0];assert.equal(record.ledger.entries[0].baseCents,52000);
    action('edit');change('ex-split-mode','custom');w.document.querySelector('[data-share]').value='500';await submit();assert.match(get('ex-error').textContent,/分摊金额/);assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].baseCents,52000);action('close');await new Promise(r=>setTimeout(r,1));
    action('delete');assert.equal(w.TravelExpenses.summary(w.travelSyncBridge.getRecords()[0].ledger).paid,0);action('restore');assert.equal(w.TravelExpenses.summary(w.travelSyncBridge.getRecords()[0].ledger).paid,52000);
    action('edit');set('ex-entry-title','本机未保存的标题');const records=w.travelSyncBridge.getRecords();records[0].ledger.entries[0].title='另一台设备改过的标题';w.travelSyncBridge.replaceRecords(records);await submit();assert.match(get('ex-error').textContent,/其他设备更新/);assert.equal(get('ex-entry-title').value,'本机未保存的标题');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].title,'另一台设备改过的标题');assert.deepEqual(errors,[]);
  }finally{ui.dom.window.close();}
});

test('cancelling a new ledger restores the trip library without creating a record',async()=>{
  const ui=await setup();try{ui.get('tr-new-ledger').click();ui.action('close');await new Promise(r=>setTimeout(r,5));assert.equal(ui.get('travel-directions').hidden,false);assert.equal(ui.get('travel-expenses').hidden,true);assert.equal(ui.w.travelSyncBridge.getRecords().length,0);}finally{ui.dom.window.close();}
});

test('standalone entry lists existing ledgers, creates without itinerary steps, and preserves reload links',async()=>{
  const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
  try{
    assert.equal(get('travel-expenses').hidden,false);assert.equal(get('travel-directions').hidden,true);assert.equal(get('ex-title').textContent,'旅行账本');
    action('new-ledger');action('close');await new Promise(r=>setTimeout(r,5));assert.equal(get('ex-title').textContent,'旅行账本');assert.equal(get('travel-directions').hidden,true);
    action('new-ledger');set('ex-new-title','东京账本');await submit();const record=w.travelSyncBridge.getRecords()[0];assert(w.location.search.includes(record.id));assert.equal(get('ex-title').textContent,'东京账本');
    action('add');set('ex-entry-title','车票');set('ex-entry-amount','280');await submit();
    const key='travel-routes-prototype-trips-v1';const reload=await setup({[key]:w.localStorage.getItem(key)},'expenses/?record='+record.id);try{assert.equal(reload.get('ex-title').textContent,'东京账本');assert(reload.get('ex-content').textContent.includes('280.00'));}finally{reload.dom.window.close();}
    action('back');assert.equal(get('ex-title').textContent,'旅行账本');assert(!w.location.search.includes('record='));assert(get('ex-content').textContent.includes('东京账本'));assert.equal(get('travel-directions').hidden,true);assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});

test('journey entry links an existing ledger without duplicating expenses and reopens it on the next visit',async()=>{
  const first=await setup();const key='travel-routes-prototype-trips-v1';let saved;
  try{first.get('tr-new-ledger').click();first.set('ex-new-title','之前记的冰岛费用');await first.submit();first.action('add');first.set('ex-entry-title','租车');first.set('ex-entry-amount','2400');await first.submit();saved=first.w.localStorage.getItem(key);}finally{first.dom.window.close();}
  const ui=await setup({[key]:saved},'expenses/?trip=iceland');
  try{
    assert.match(ui.get('ex-title').textContent,/费用/);ui.action('link-ledger');await ui.submit();let record=ui.w.travelSyncBridge.getRecords()[0];assert.equal(record.sourceRoute,'iceland');assert.equal(record.ledger.entries.length,1);assert.equal(ui.w.travelSyncBridge.getRecords().length,1);assert.equal(ui.get('ex-trip-link'),null);assert.equal(ui.w.document.querySelector('.ex-header .ex-brand'),null);
    const reload=await setup({[key]:ui.w.localStorage.getItem(key)},'expenses/?trip=iceland');try{assert.equal(reload.get('ex-title').textContent,'之前记的冰岛费用');assert.equal(reload.w.travelSyncBridge.getRecords().length,1);assert(reload.get('ex-content').textContent.includes('2,400.00'));}finally{reload.dom.window.close();}
    ui.w.travelSyncBridge.switchAccount({id:'other-user',name:'另一个账号'});assert.equal(ui.get('travel-directions').hidden,true);assert.equal(ui.w.travelSyncBridge.getRecords().length,0);assert(!ui.get('ex-content').textContent.includes('2,400.00'));
    ui.w.travelSyncBridge.switchAccount(null);assert.equal(ui.get('ex-title').textContent,'之前记的冰岛费用');assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});

test('new journey ledger records its association, while invalid journey input never becomes a link',async()=>{
  const ui=await setup({},'expenses/?trip=iceland');try{ui.action('new-ledger');assert(ui.get('ex-new-title').value.includes('冰岛'));await ui.submit();assert.equal(ui.w.travelSyncBridge.getRecords()[0].sourceRoute,'iceland');}finally{ui.dom.window.close();}
  const bad=await setup({},'expenses/?trip='+encodeURIComponent('../private?x=<img>'));try{assert.equal(bad.get('ex-title').textContent,'旅行账本');assert.equal(bad.get('ex-trip-link'),null);assert.equal(bad.w.travelSyncBridge.getRecords().length,0);}finally{bad.dom.window.close();}
});

test('purpose shortcuts fill title/category, persist custom options, and preserve the unfinished entry',async()=>{
  const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;const key='travel-routes-prototype-trips-v1';
  try{
    action('new-ledger');set('ex-new-title','常用用途测试');await submit();action('add');action('purpose-use');assert.equal(get('ex-entry-title').value,'酒店');assert.equal(get('ex-entry-category').value,'住宿');assert.equal(w.document.activeElement.id,'ex-entry-amount');set('ex-entry-amount','800');
    get('ex-purpose-manager').open=true;action('purpose-add');w.document.querySelector('.ex-purpose-inline:not([hidden]) [data-purpose-title]').value='机场接送';w.document.querySelector('.ex-purpose-inline:not([hidden]) [data-purpose-category]').value='交通';action('purpose-save');assert.equal(get('ex-error').textContent,'');assert.equal(get('ex-entry-title').value,'酒店');assert.equal(get('ex-entry-amount').value,'800');
    const purpose=w.travelSyncBridge.getRecords()[0].ledger.purposes.find(p=>p.title==='机场接送');assert(purpose);w.document.querySelector('[data-action="purpose-group"][data-group="交通/加油"]').click();action('purpose-expand');w.document.querySelector('[data-action="purpose-use"][data-id="'+purpose.id+'"]').click();assert.equal(get('ex-entry-title').value,'机场接送');assert.equal(get('ex-entry-category').value,'交通');await submit();assert.equal(get('ex-error').textContent,'');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].title,'机场接送');
    const record=w.travelSyncBridge.getRecords()[0];const reload=await setup({[key]:w.localStorage.getItem(key)},'expenses/?record='+record.id);try{reload.action('add');reload.action('purpose-expand');assert(reload.get('ex-purpose-grid').textContent.includes('机场接送'));}finally{reload.dom.window.close();}
    assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});

test('editing/removing a purpose does not rewrite historical entries; cancellation and duplicates are handled',async()=>{
  const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
  try{
    action('new-ledger');set('ex-new-title','快捷选项');await submit();action('add');action('purpose-use');set('ex-entry-amount','100');await submit();action('add');get('ex-purpose-manager').open=true;
    w.document.querySelector('[data-purpose-title]').value='酒店住宿';action('purpose-cancel');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.purposes,undefined);
    get('ex-purpose-manager').open=true;w.document.querySelector('[data-purpose-title]').value='酒店住宿';action('purpose-save');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].title,'酒店');assert(get('ex-purpose-grid').textContent.includes('酒店住宿'));
    action('purpose-add');w.document.querySelector('.ex-purpose-inline:not([hidden]) [data-purpose-title]').value='酒店住宿';action('purpose-save');assert.match(get('ex-error').textContent,/重复/);assert.equal(w.travelSyncBridge.getRecords()[0].ledger.purposes.length,15);action('purpose-cancel');get('ex-purpose-manager').open=true;action('purpose-remove');action('purpose-save');assert(!get('ex-purpose-grid').textContent.includes('酒店住宿'));assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].title,'酒店');
    action('close');await new Promise(r=>setTimeout(r,5));w.travelSyncBridge.switchAccount({id:'new-account',name:'新账号'});action('new-ledger');set('ex-new-title','新账号旅行');await submit();action('add');assert(get('ex-purpose-grid').textContent.includes('酒店'));assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});

test('multi-day rent stays one entry with full amount, persists and can revert to a single day',async()=>{
  const ui=await setup({},'expenses/');const {w,get,action,set,change,submit}=ui;
  try{
    action('new-ledger');set('ex-new-title','四人七天租车');await submit();action('settings');
    for(const name of ['甲','乙','丙']){action('add-person');const inputs=w.document.querySelectorAll('[data-name]');inputs[inputs.length-1].value=name;}await submit();
    action('add');assert.equal(get('ex-entry-day'),null);assert(get('ex-date-end-label').hidden);
    set('ex-entry-title','租车');set('ex-entry-amount','2800');change('ex-entry-allocation','range');set('ex-entry-date','2026-10-02');set('ex-entry-date-end','2026-10-08');
    assert(!get('ex-date-end-label').hidden);assert.match(get('ex-allocation-preview').textContent,/共 7 天/);assert.equal(get('ex-allocation-preview').querySelectorAll('tbody tr').length,7);
    assert.match(get('ex-allocation-preview').querySelector('tbody tr').textContent,/¥400.00.*¥100.00/);await submit();
    const record=w.travelSyncBridge.getRecords()[0],saved=record.ledger.entries[0];assert.equal(record.ledger.entries.length,1);assert.equal(saved.dateEnd,'2026-10-08');assert.equal(w.TravelExpenses.summary(record.ledger).paid,280000);
    assert.equal(get('ex-date-filter'),null);assert.equal(get('ex-day-filter'),null);
    change('ex-category-filter','其他');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);assert.match(get('ex-content').querySelector('.ex-entry-money').textContent,/¥2,800.00/);assert.match(get('ex-balance').textContent,/¥2,800.00/);
    const key='travel-routes-prototype-trips-v1';const reload=await setup({[key]:w.localStorage.getItem(key)},'expenses/?record='+record.id);try{assert.equal(reload.w.travelSyncBridge.getRecords()[0].ledger.entries[0].dateEnd,'2026-10-08');}finally{reload.dom.window.close();}
    action('edit');set('ex-entry-date-end','2026-10-01');await submit();assert.match(get('ex-error').textContent,/结束日期/);assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].dateEnd,'2026-10-08');
    change('ex-entry-allocation','single');assert(get('ex-entry-date-end').disabled);await submit();const updated=w.travelSyncBridge.getRecords()[0].ledger.entries[0];assert.equal(updated.dateEnd,undefined);assert.equal(updated.createdAt,saved.createdAt);assert.equal(updated.baseCents,280000);
    assert.match(get('ex-content').querySelector('.ex-entry-money').textContent,/¥2,800.00/);assert.deepEqual(ui.errors,[]);
  }finally{ui.dom.window.close();}
});


test('quick capture, advanced payer shares, pool topups, budgets and undo use persisted ledger fields',async()=>{
 const ui=await setup({},'expenses/?trip=iceland');const {w,get,action,set,change,submit}=ui;
 try{action('new-ledger');set('ex-new-title','增强验收');await submit();action('settings');action('add-person');w.document.querySelectorAll('[data-name]')[1].value='乙';await submit();
 action('pool-keeper');await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.poolKeeperId,'self');action('pool-topup');set('ex-topup-amount','100');await submit();assert.equal(w.TravelExpenses.poolSummary(w.travelSyncBridge.getRecords()[0].ledger).balance,10000);
 action('add');assert.equal(get('ex-entry-amount').closest('.ex-quick').querySelector('input').id,'ex-entry-amount');action('purpose-expand');w.document.querySelector('[data-template="停车"]').click();set('ex-entry-amount','50');change('ex-entry-payer','');assert(get('ex-multiple-payers').disabled);await submit();assert.equal(get('ex-error').textContent,'');let l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.entries[0].fromPool,true);assert.equal(l.entries[0].category,'交通/加油');assert.equal(w.TravelExpenses.poolSummary(l).balance,5000);
 action('add');set('ex-entry-title','多人付款');set('ex-entry-amount','10.01');change('ex-split-mode','percent');const shares=w.document.querySelectorAll('[data-share]');shares[0].value='30';shares[1].value='70';get('ex-multiple-payers').checked=true;const payments=w.document.querySelectorAll('[data-payer-amount]');payments[0].value='4.01';payments[1].value='6';await submit();assert.equal(get('ex-error').textContent,'');l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.entries[1].payers.length,2);assert.equal(l.entries[1].shares.reduce((n,s)=>n+s.cents,0),1001);assert.equal(l.entries[1].splitMode,'percent');
 action('budgets');set('ex-budget','500');w.document.querySelector('[data-category-budget="交通/加油"]').value='40';await submit();assert.equal(w.travelSyncBridge.getRecords()[0].ledger.categoryBudgets['交通/加油'],4000);assert(get('ex-content').querySelector('.ex-over-budget'));
 action('pool-keeper');change('ex-pool-keeper',l.people[1].id);await submit();l=w.travelSyncBridge.getRecords()[0].ledger;assert(l.transfers.some(t=>t.poolMove&&t.cents===5000));assert.equal(Object.values(w.TravelExpenses.summary(l).people).reduce((n,p)=>n+p.balance,0),0);
 view(ui,'overview');w.document.querySelector('[data-action="edit"][data-id="'+l.entries[0].id+'"]').click();assert(get('ex-entry-payer').selectedOptions[0].dataset.pool);await submit();l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.entries[0].payerId,'self');assert.equal(l.entries[0].fromPool,true);
 w.document.querySelector('[data-action="edit"][data-id="'+l.entries[0].id+'"]').click();change('ex-entry-payer',l.people[1].id);assert(!get('ex-multiple-payers').disabled);await submit();l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.entries[0].fromPool,false);assert.equal(l.entries[0].payerId,l.people[1].id);assert.equal(get('ex-error').textContent,'');assert.deepEqual(ui.errors,[]);
 }finally{ui.dom.window.close();}
});

test('date-based currency chooses itinerary country, manual currency survives and historical edits keep their rate',async()=>{
 const ui=await setup({},'expenses/?trip=iceland');const {w,get,action,set,change,submit}=ui;
 try{action('new-ledger');await submit();action('add');set('ex-entry-title','日期币种');change('ex-entry-date','2026-10-04');assert.equal(get('ex-entry-currency').value,'ISK');set('ex-entry-rate','0.052');set('ex-entry-amount','1000');await submit();assert.equal(get('ex-error').textContent,'');action('edit');assert.equal(get('ex-entry-rate').value,'0.052');change('ex-entry-date','2026-09-20');assert.equal(get('ex-entry-currency').value,'ISK');action('close');await new Promise(r=>setTimeout(r,5));action('add');change('ex-entry-currency','USD');change('ex-entry-date','2026-10-04');assert.equal(get('ex-entry-currency').value,'USD');assert.deepEqual(ui.errors,[]);
 }finally{ui.dom.window.close();}
});

test('editing legacy planned expenses preserves their status and local receipts without upload controls',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','历史记录');await submit();action('add');action('purpose-use');set('ex-entry-amount','120');await submit();
  const records=w.travelSyncBridge.getRecords(),bill=records[0].ledger.entries[0];bill.status='planned';
  w.travelSyncBridge.replaceRecords(records);
  get('travel-expenses').remove();const writes=[];
  w.TravelReceipts={list:async()=>[bill.id],put:async()=>writes.push('put'),remove:async()=>writes.push('remove')};
  w.TRAVEL_PUBLIC_ROUTES=authorizedRoutes();w.eval(await read('assets/expenses.js'));
  await new Promise(r=>setTimeout(r,10));
  assert(get('ex-content').querySelector('[data-action="view-receipt"]'));
  action('edit');assert.equal(get('ex-entry-more'),null);assert.equal(get('ex-entry-status'),null);assert.equal(get('ex-receipt-file'),null);
  set('ex-entry-note','只修改备注');await submit();
  const saved=w.travelSyncBridge.getRecords()[0].ledger.entries[0];
  assert.equal(saved.status,'planned');assert.equal(saved.baseCents,12000);assert.equal(saved.note,'只修改备注');assert.equal(saved.createdAt,bill.createdAt);
  assert.equal(w.TravelExpenses.summary(w.travelSyncBridge.getRecords()[0].ledger).paid,0);
  assert(get('ex-content').querySelector('[data-action="view-receipt"]'));assert.deepEqual(writes,[]);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('member budgets can be set independently, cleared, reloaded and shown as spending remaining or overspend',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
 try{
  seedLedger(ui,2);view(ui,'team');action('budgets');
  assert.equal(get('ex-personal-budget').value,'5000.00');
  const budget=(id,value)=>{const input=w.document.querySelector('[data-member-budget="'+id+'"]');input.value=value;input.dispatchEvent(new w.Event('input',{bubbles:true}));};
  budget('b','100');budget('c','10');budget('d','0');await submit();
  let l=w.travelSyncBridge.getRecords()[0].ledger;
  assert.equal(l.people[0].budgetCents,undefined,'unmodified private budget is not published');assert.equal(l.personalBudgetCents,500000);
  assert.deepEqual([...l.people.slice(1)].map(p=>p.budgetCents),[10000,1000,0]);
  const card=id=>get('ex-content').querySelector('[data-person-id="'+id+'"]');
  assert.equal(card('b').querySelector('[data-team-remaining]').textContent,'¥50.00');assert.match(card('c').textContent,/超出预算¥40.00/);assert.match(card('d').textContent,/超出预算¥50.00/);
  card('b').click();assert.match(get('ex-content').textContent,/预算还剩 ¥50.00/);
  view(ui,'team');action('budgets');budget('self','200');budget('b','');await submit();
  l=w.travelSyncBridge.getRecords()[0].ledger;assert.equal(l.people[0].budgetCents,20000);assert.equal(l.people[1].budgetCents,null);assert.equal(card('b').querySelector('[data-team-remaining]').textContent,'—');
  const key='travel-routes-prototype-trips-v1',reloaded=await setup({[key]:w.localStorage.getItem(key)},'expenses/');
  try{assert.equal(reloaded.w.travelSyncBridge.getRecords()[0].ledger.people[0].budgetCents,20000);}finally{reloaded.w.close();}
  assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('personal secondary purposes combine legacy categories and refunds with exact member totals',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action}=ui;
 try{
  seedLedger(ui,6);const records=w.travelSyncBridge.getRecords(),l=records[0].ledger;
  l.entries.forEach((e,i)=>{e.category=i===0?'交通':'交通/加油';e.title=i===2?'租车':i===3?'<img src=x onerror=alert(1)>':'机票';});l.entries[4].deleted=true;l.entries[5].status='planned';
  l.entries.push({id:'flight-refund',type:'refund',title:'航班取消退款',status:'paid',category:'交通',currency:'CNY',amountMinor:1200,rateMicros:1000000,baseCents:1200,baseMode:'rate',payerId:'self',originalId:'bill-0',date:'2026-10-09',day:null});
  w.travelSyncBridge.replaceRecords(records);const before=JSON.stringify(w.travelSyncBridge.getRecords());view(ui,'board');
  assert.equal(get('ex-content').querySelectorAll('[data-action="board-category"]').length,1);action('board-category');
  const choose=title=>[...get('ex-content').querySelectorAll('[data-action="board-purpose"]')].find(b=>b.dataset.purpose===title).click();
  assert.equal(get('ex-content').querySelectorAll('[data-action="board-purpose"]').length,4);assert.equal(get('ex-content').querySelector('img'),null);
  choose('机票');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,3);assert.match(get('ex-content').querySelector('.ex-board-subtotal').textContent,/机票 · 3 笔 · 我花费 ¥47.02/);assert.match(get('ex-content').querySelector('.ex-board-details').textContent,/航班取消退款/);assert.equal(w.document.activeElement.dataset.purpose,'机票');
  w.document.querySelector('[data-action="board-person"][data-person-id="b"]').click();assert.equal(get('ex-content').querySelector('[data-action="board-purpose"][data-purpose=""]').getAttribute('aria-pressed'),'true');choose('机票');assert.match(get('ex-content').querySelector('.ex-board-subtotal').textContent,/乙花费 ¥47.00/);
  choose('<img src=x onerror=alert(1)>');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);assert.equal(get('ex-content').querySelector('img'),null);
  action('board-categories');action('board-category');assert.equal(get('ex-content').querySelector('[data-action="board-purpose"][data-purpose=""]').getAttribute('aria-pressed'),'true');assert.equal(JSON.stringify(w.travelSyncBridge.getRecords()),before);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('secondary purpose totals cover all matching bills and pagination resets when changing purpose',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action}=ui;
 try{
  seedLedger(ui,65);const records=w.travelSyncBridge.getRecords();records[0].ledger.entries.forEach((e,i)=>{e.title=i===64?'租车':'机票';e.category='交通/加油';});w.travelSyncBridge.replaceRecords(records);view(ui,'board');action('board-category');
  const choose=title=>[...get('ex-content').querySelectorAll('[data-action="board-purpose"]')].find(b=>b.dataset.purpose===title).click();
  choose('机票');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,30);assert.match(get('ex-content').querySelector('.ex-board-subtotal').textContent,/64 笔 · 我花费 ¥1,600.64/);action('more-entries');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,60);action('more-entries');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,64);
  choose('租车');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);assert.equal(get('ex-content').querySelector('[data-action="more-entries"]'),null);choose('');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,30);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('team secondary purposes show whole-bill totals, combine legacy categories and deduct original-purpose refunds',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action}=ui;
 try{
  seedLedger(ui,6);const records=w.travelSyncBridge.getRecords(),l=records[0].ledger;
  l.entries.forEach((e,i)=>{e.category=i===0?'交通':'交通/加油';e.title=i===2?'租车':i===3?'<img src=x onerror=alert(1)>':'机票';});l.entries[4].deleted=true;l.entries[5].status='planned';
  l.entries[1].shares=[{personId:'b',cents:10001}];
  l.entries.push({id:'flight-refund',type:'refund',title:'航班取消退款',status:'paid',category:'交通',currency:'CNY',amountMinor:1200,rateMicros:1000000,baseCents:1200,baseMode:'rate',payerId:'self',originalId:'bill-0',date:'2026-10-09',day:null});
  l.transfers.push({id:'topup',type:'pool_topup',from:'b',to:'self',cents:5000,date:'2026-10-02'},{id:'repayment',type:'settlement',from:'c',to:'self',cents:4000,date:'2026-10-02'});
  w.travelSyncBridge.replaceRecords(records);const before=JSON.stringify(w.travelSyncBridge.getRecords());view(ui,'team');
  assert.equal(get('ex-content').querySelectorAll('[data-action="team-category"]').length,1);action('team-category');
  const choose=title=>[...get('ex-content').querySelectorAll('[data-action="team-purpose"]')].find(b=>b.dataset.purpose===title).click();
  assert.equal(get('ex-content').querySelectorAll('[data-action="team-purpose"]').length,4);assert.match(get('ex-content').querySelector('.ex-board-subtotal').textContent,/团队花费 ¥388.04/);
  choose('机票');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,3);assert.match(get('ex-content').querySelector('.ex-board-subtotal').textContent,/机票 · 3 笔 · 团队花费 ¥188.02/);assert.match(get('ex-content').querySelector('.ex-board-details').textContent,/航班取消退款/);assert.equal(w.document.activeElement.dataset.purpose,'机票');
  view(ui,'board');action('board-category');assert.equal(get('ex-content').querySelector('[data-action="board-purpose"][data-purpose=""]').getAttribute('aria-pressed'),'true');view(ui,'team');assert.equal(get('ex-content').querySelector('[data-purpose="机票"]').getAttribute('aria-pressed'),'true');
  choose('<img src=x onerror=alert(1)>');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);assert.equal(get('ex-content').querySelector('img'),null);
  action('team-categories');action('team-category');assert.equal(get('ex-content').querySelector('[data-action="team-purpose"][data-purpose=""]').getAttribute('aria-pressed'),'true');assert.equal(JSON.stringify(w.travelSyncBridge.getRecords()),before);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('team purpose subtotals include every page and changing purposes resets pagination',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action}=ui;
 try{
  seedLedger(ui,65);const records=w.travelSyncBridge.getRecords();records[0].ledger.entries.forEach((e,i)=>{e.title=i===64?'租车':'机票';e.category='交通/加油';});w.travelSyncBridge.replaceRecords(records);view(ui,'team');action('team-category');
  const choose=title=>[...get('ex-content').querySelectorAll('[data-action="team-purpose"]')].find(b=>b.dataset.purpose===title).click();
  choose('机票');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,30);assert.match(get('ex-content').querySelector('.ex-board-subtotal').textContent,/64 笔 · 团队花费 ¥6,400.64/);action('more-entries');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,60);action('more-entries');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,64);
  choose('租车');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,1);assert.equal(get('ex-content').querySelector('[data-action="more-entries"]'),null);choose('');assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,30);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('purpose manager opens one inline editor, preserves drafts between items and saves without altering the bill',async()=>{
 const ui=await setup({},'expenses/');const {w,get,action,set,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','用途编辑');await submit();action('add');action('purpose-use');set('ex-entry-amount','123.45');
  assert.equal(get('ex-entry-amount').getAttribute('inputmode'),'decimal');assert.equal(w.document.querySelector('.ex-keypad'),null);assert.equal(w.document.querySelector('[data-action="digit"]'),null);
  get('ex-purpose-manager').open=true;
  const choose=title=>[...w.document.querySelectorAll('[data-action="purpose-edit"]')].find(b=>b.textContent.trim()===title).click();
  assert.equal(w.document.querySelectorAll('.ex-purpose-inline:not([hidden])').length,0);assert(w.document.querySelectorAll('.ex-purpose-manage-group').length>1);
  choose('酒店');let field=w.document.querySelector('.ex-purpose-inline:not([hidden]) [data-purpose-title]');field.value='湖边酒店';const hotelId=field.dataset.purposeTitle;
  choose('民宿');assert.equal(w.document.querySelectorAll('.ex-purpose-inline:not([hidden])').length,1);assert.equal(w.document.querySelector('[data-purpose-title="'+hotelId+'"]').value,'湖边酒店');
  w.document.querySelector('.ex-purpose-inline:not([hidden]) [data-purpose-category]').value='其他';w.document.querySelector('.ex-purpose-inline:not([hidden]) [data-action="purpose-done"]').click();
  assert.equal(w.document.querySelectorAll('.ex-purpose-inline:not([hidden])').length,0);assert.equal(w.travelSyncBridge.getRecords()[0].ledger.purposes,undefined);
  action('purpose-save');let saved=w.travelSyncBridge.getRecords()[0].ledger.purposes;assert.equal(saved.find(p=>p.id===hotelId).title,'湖边酒店');assert.equal(saved.find(p=>p.title==='民宿').category,'其他');assert.equal(get('ex-entry-title').value,'酒店');assert.equal(get('ex-entry-amount').value,'123.45');
  action('purpose-add');assert.equal(w.document.querySelectorAll('.ex-purpose-inline:not([hidden])').length,1);assert(w.document.activeElement.hasAttribute('data-purpose-title'));action('purpose-cancel');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.purposes.length,saved.length);assert.deepEqual(ui.errors,[]);
 }finally{w.close();}
});

test('actual RMB charge works offline with no reference rate and divided expenses keep their receipt when restored',async()=>{
 const ui=await setup({},'expenses/');const {w,action,get,set,change,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','旅行中的扣款');await submit();
  action('add');action('purpose-use');change('ex-entry-currency','JPY');set('ex-entry-amount','12000');set('ex-entry-actual','587.31');
  assert.equal(get('ex-entry-rate').value,'');assert(!get('ex-entry-rate').required);await submit();
  const bill=w.travelSyncBridge.getRecords()[0].ledger.entries[0];assert.equal(bill.baseMode,'actual');assert.equal(bill.baseCents,58731);assert.equal(bill.rateMicros,48943);
  const receipts=new Set([bill.id]);get('travel-expenses').remove();
  w.TravelReceipts={list:async()=>[...receipts],remove:async(scope,id)=>receipts.delete(id)};w.eval(await read('assets/expenses.js'));await new Promise(r=>setTimeout(r,10));
  action('delete');await new Promise(r=>setTimeout(r,5));assert(receipts.has(bill.id));
  action('restore');await new Promise(r=>setTimeout(r,5));assert(get('ex-content').querySelector('[data-action="view-receipt"]'));
 }finally{w.close();}
});

test('long allocation tables materialize on demand and writing a note preserves the open preview',async()=>{
 const ui=await setup({},'expenses/');const {w,action,get,set,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','长旅程');await submit();action('add');action('purpose-use');
  set('ex-entry-amount','366');set('ex-entry-allocation','range');set('ex-entry-date','2028-01-01');set('ex-entry-date-end','2028-12-31');
  const preview=get('ex-allocation-preview'),detail=preview.querySelector('details');assert(detail);assert.equal(preview.querySelectorAll('tbody tr').length,0);
  detail.open=true;await new Promise(r=>setTimeout(r,5));const table=detail.querySelector('table');
  assert.equal(table.querySelectorAll('tbody tr').length,366);
  set('ex-entry-note','已付');assert.equal(preview.querySelector('table'),table);assert(detail.open);
  await submit();const saved=get('ex-content').querySelector('.ex-allocation');
  assert.equal(saved.querySelectorAll('tbody tr').length,0);
  saved.open=true;await new Promise(r=>setTimeout(r,5));assert.equal(saved.querySelectorAll('tbody tr').length,366);
 }finally{w.close();}
});

test('failed local persistence leaves the bill draft open, the old ledger intact and sync quiet until retry',async()=>{
 const ui=await setup({},'expenses/');const {w,action,get,set,submit}=ui;
 try{
  action('new-ledger');set('ex-new-title','离线旅费');await submit();action('add');action('purpose-use');set('ex-entry-amount','86.20');
  const before=JSON.stringify(w.travelSyncBridge.getRecords()),events=[];
  for(const name of ['travel-records-change','travel-local-change'])w.addEventListener(name,()=>events.push(name));
  const original=w.Storage.prototype.setItem;w.Storage.prototype.setItem=function(){throw new w.DOMException('full','QuotaExceededError');};
  await submit();assert(get('ex-dialog').open);assert.match(get('ex-error').textContent,/未能保存/);assert.equal(get('ex-entry-amount').value,'86.20');
  assert.equal(JSON.stringify(w.travelSyncBridge.getRecords()),before);assert.deepEqual(events,[]);
  w.Storage.prototype.setItem=original;await submit();assert(!get('ex-dialog').open);assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries[0].baseCents,8620);
  assert.deepEqual(events,['travel-records-change','travel-local-change']);
 }finally{w.close();}
});

test('a long expanded stream retains unrelated live rows and refreshes changed rows and people after sync',async()=>{
 const ui=await setup({},'expenses/');const {w,action,get}=ui;
 try{
  const id=seedLedger(ui,105);for(let n=0;n<3;n++)action('more-entries');
  const host=get('ex-content'),row=host.querySelector('[data-entry-id="bill-5"]'),summary=row.querySelector('summary');row.open=true;
  const other=host.querySelector('[data-entry-id="bill-8"]');other.querySelector('[data-action="delete"]').click();await new Promise(r=>setTimeout(r,5));
  assert.equal(host.querySelectorAll('.ex-entry').length,104);assert.equal(host.querySelector('[data-entry-id="bill-5"]'),row);assert.equal(row.querySelector('summary'),summary);assert(row.open);
  action('restore');await new Promise(r=>setTimeout(r,5));assert.equal(host.querySelectorAll('.ex-entry').length,105);
  const records=w.travelSyncBridge.getRecords(),ledger=records.find(r=>r.id===id).ledger;ledger.entries.find(e=>e.id==='bill-5').title='车费更新';ledger.people[0].name='旅人';
  w.travelSyncBridge.replaceRecords(records);assert.match(row.textContent,/车费更新/);assert.match(row.textContent,/旅人/);assert(row.open);
 }finally{w.close();}
});

test('only an open changed bill in a verified foreground session survives network loss, including button-only changes',async()=>{
 for(const mode of ['blank','purpose','amount','reverted']){
  const ui=await setup({},'expenses/');const {w,action,get,set,submit}=ui;
  const root=w.document.documentElement,tick=()=>new Promise(resolve=>setTimeout(resolve,5));
  try{
   w.AbortSignal=AbortSignal;w.fetch=async()=>Response.json({user:{id:'local-tester',name:'Tester'},access:{allowed:true}});
   w.eval(await read('assets/session-gate.js'));await tick();assert(w.TravelSession?.user);
   action('new-ledger');set('ex-new-title','离线表单');await submit();action('add');await tick();
   if(mode==='purpose')action('purpose-use');
   if(['amount','reverted'].includes(mode))set('ex-entry-amount','56');
   if(mode==='reverted')set('ex-entry-amount','');
   Object.defineProperty(w.navigator,'onLine',{value:false,configurable:true});
   w.dispatchEvent(new w.Event('offline'));
   const keep=mode==='purpose'||mode==='amount';
   assert.equal(root.hasAttribute('data-offline-editor'),keep,mode);
   assert.equal(root.hasAttribute('data-session-pending'),!keep,mode);
   if(mode==='purpose')assert.equal(get('ex-entry-title').value,'酒店');
   if(mode==='amount'){
    assert.equal(get('ex-entry-amount').value,'56');
    get('ex-dialog').close();await tick();
    assert(root.hasAttribute('data-session-pending'),'closing the edited bill ends offline access');
    assert(!root.hasAttribute('data-offline-editor'));
   }
   Object.defineProperty(w.document,'hidden',{value:true,configurable:true});
   w.document.dispatchEvent(new w.Event('visibilitychange'));assert(root.hasAttribute('data-session-pending'),mode+' background');
   assert(!root.hasAttribute('data-offline-editor'));
  }finally{w.close();}
 }
});
