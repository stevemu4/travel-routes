import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {makeApi} from '../server/sync-api.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const wait=()=>new Promise(r=>setTimeout(r,5));
async function until(check){for(let n=0;n<200;n++){if(check())return;await wait();}assert(check(),'Timed out waiting for UI');}
test('two independent logged-in browsers invite, join, add expenses, reload and merge simultaneous additions',async()=>{
 const data=new Map();const store={get:async k=>structuredClone(data.get(k)||null),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),delete:async k=>data.delete(k)};const api=makeApi(store,{rateLimit:false});
 const errors=[];
 async function browser(name){
  const dom=new JSDOM(await read('dist/expenses/index.html'),{url:'https://travel.test/expenses/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;let cookie='';
  Object.defineProperty(w,'crypto',{value:webcrypto});w.TextEncoder=TextEncoder;w.scrollTo=()=>{};w.structuredClone=structuredClone;w.AbortController=AbortController;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){if(!this.open)return;this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.fetch=async(path,options={})=>{const headers=new Headers(options.headers);headers.set('Origin','https://travel.test');headers.set('Cookie',cookie);const response=await api(new Request('https://travel.test'+path,{...options,headers}));if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];return response;};
  w.addEventListener('error',e=>errors.push(e.error));
  w.eval(await read('assets/expenses-core.js'));for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);w.eval(await read('assets/ledger-merge.js'));w.eval(await read('assets/shared-ledgers.js'));w.eval(await read('assets/expenses.js'));
  const merge=await import('../assets/sync-merge.js');w.mergeRecords=merge.mergeRecords;w.sameRecord=merge.sameRecord;
  await w.eval('(async()=>{'+(await read('assets/cloud.js')).replace(/^import[^\n]+\n/,'')+'})()');
  const get=id=>w.document.getElementById(id),action=n=>{const b=w.document.querySelector('[data-action="'+n+'"]');assert(b,n);b.click();},set=(id,v)=>{get(id).value=v;get(id).dispatchEvent(new w.Event('input',{bubbles:true}));},submit=async()=>{get('ex-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>!get('ex-submit').disabled);await wait();};
  get('account-register').click();set('account-username',name);set('account-password','123456');await get('account-form').onsubmit({preventDefault(){}});get('recovery-done').click();await wait();
  return {dom,w,get,action,set,submit};
 }
 const a=await browser('owner'),b=await browser('friend');
 try{
  a.action('new-ledger');a.set('ex-new-title','一起去冰岛');await a.submit();a.action('settings');a.action('add-person');a.w.document.querySelectorAll('[data-name]')[1].value='小林';await a.submit();
  a.action('add');a.set('ex-entry-title','共同酒店');a.set('ex-entry-amount','600');a.set('ex-entry-allocation','range');a.set('ex-entry-date','2026-10-02');a.set('ex-entry-date-end','2026-10-04');await a.submit();
  const firstCreatedAt=a.w.travelSyncBridge.getRecords()[0].ledger.entries[0].createdAt;assert(Number.isFinite(Date.parse(firstCreatedAt)));
  a.action('share');await until(()=>/^\d{6}$/.test(a.get('ex-invite-code')?.textContent||''));assert.equal(a.get('ex-share-preview'),null);assert(a.get('ex-dialog').open);const code=a.get('ex-invite-code').textContent;
  b.action('join-ledger');b.set('ex-join-code',code);await b.submit();const person=b.get('ex-join-person').options[2].value;b.set('ex-join-person',person);await b.submit();
  assert.equal(b.get('ex-title').textContent,'一起去冰岛');assert.equal(b.w.travelShared.getRecords()[0].ledger.entries.length,1);assert.equal(b.w.travelShared.getRecords()[0].ledger.selfId,person);
  assert.equal(b.w.travelShared.getRecords()[0].ledger.entries[0].createdAt,firstCreatedAt);assert.equal(b.w.travelShared.getRecords()[0].ledger.entries[0].dateEnd,'2026-10-04');assert.equal(b.w.TravelExpenses.allocation(b.w.travelShared.getRecords()[0].ledger.entries[0],'2026-10-03').baseCents,20000);
  b.action('add');b.set('ex-entry-title','小林的车费');b.set('ex-entry-amount','100');await b.submit();assert.equal(b.get('ex-error').textContent,'');
  a.action('close');await a.w.travelShared.refresh();assert.equal(a.w.travelShared.getRecords().length,1);assert.equal(a.w.travelShared.getRecords()[0].ledger.entries.length,2);
  a.action('add');a.set('ex-entry-title','未保存的餐费');a.set('ex-entry-amount','80');
  b.action('add');b.set('ex-entry-title','门票');b.set('ex-entry-amount','90');await b.submit();await a.submit();
  // Simultaneous additions no longer bounce: the stale device merges with the server copy and uploads.
  assert.equal(a.get('ex-error').textContent,'');assert(!a.get('ex-dialog').open);
  await until(()=>a.w.travelShared.pendingCount()===0);
  assert.deepEqual([...a.w.travelShared.getRecords()[0].ledger.entries.map(e=>e.title)].sort(),['共同酒店','小林的车费','未保存的餐费','门票'].sort());
  assert.match(a.get('ex-save-status').textContent,/已同步/);
  await b.get('account-logout').onclick();assert.equal(b.w.travelShared.getRecords().length,0);b.get('account-open').click();b.set('account-username','friend');b.set('account-password','123456');await b.get('account-form').onsubmit({preventDefault(){}});assert.equal(b.w.travelShared.getRecords().length,1);assert.equal(b.w.travelShared.getRecords()[0].ledger.entries.length,4);
  assert.deepEqual(errors,[]);
 }finally{a.dom.window.close();b.dom.window.close();}
});
