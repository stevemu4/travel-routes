import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {JSDOM} from 'jsdom';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
async function demo(saved){
 const html=await read('dist/expenses/demo/index.html');
 const dom=new JSDOM(html,{url:'https://travel.test/expenses/demo/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,errors=[];
 Object.defineProperty(w,'crypto',{value:webcrypto});w.TextEncoder=TextEncoder;w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.localStorage.setItem('travel-routes-prototype-trips-v1','real-ledger-sentinel');
 if(saved)w.localStorage.setItem('travel-routes-demo-ledgers-v1',saved);
 w.addEventListener('error',event=>errors.push(event.error));
 for(const script of w.document.scripts){const url=script.getAttribute('src');if(url?.includes('/session-gate.js'))continue;w.eval(url?await read(new URL(url,'https://travel.test').pathname.slice(1)):script.textContent);}
 return {w,html,errors,get:id=>w.document.getElementById(id)};
}
test('demo behind the site gate isolates real storage and keeps demo edits after refresh',async()=>{
 const {w,html,get,errors}=await demo();
 try{
  assert(!html.includes('cloud-bootstrap.js'));assert(!html.includes('rel="modulepreload"'));assert.equal(get('account-open'),null);
  assert.match(get('ex-title').textContent,/示例账本/);assert.equal(get('ex-content').querySelectorAll('.ex-entry').length,10);
  const record=w.travelSyncBridge.getRecords()[0];assert.equal(record.ledger.people.length,4);assert(w.TravelExpenses.valid(record.ledger));
  assert.equal(w.document.querySelector('#journey-nav [aria-current]').dataset.section,'ledger');assert(w.document.querySelector('#journey-nav [data-section=ledger]').href.includes('/expenses/demo/'));
  w.document.querySelector('[data-action=add]').click();get('ex-entry-title').value='试记早餐';get('ex-entry-amount').value='42';get('ex-entry-currency').value='CNY';
  get('ex-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,5));
  assert.equal(get('ex-error').textContent,'');assert.equal(w.travelSyncBridge.getRecords()[0].ledger.entries.length,11);
  assert.equal(w.localStorage.getItem('travel-routes-prototype-trips-v1'),'real-ledger-sentinel');
  const reopened=await demo(w.localStorage.getItem('travel-routes-demo-ledgers-v1'));
  try{assert.equal(reopened.w.travelSyncBridge.getRecords().length,1);assert.equal(reopened.w.travelSyncBridge.getRecords()[0].ledger.entries.length,11);assert.match(reopened.get('ex-content').textContent,/试记早餐/);assert.deepEqual(reopened.errors,[]);}finally{reopened.w.close();}
  w.document.querySelector('[data-action=back]').click();w.document.querySelector('[data-action=new-ledger]').click();get('ex-new-title').value='另一份试记账本';
  get('ex-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,5));
  assert.equal(get('ex-title').textContent,'另一份试记账本');assert.equal(w.travelSyncBridge.getRecords().length,2);assert.deepEqual(errors,[]);
 }finally{w.close();}
});
