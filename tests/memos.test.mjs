import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import core from '../assets/memos-core.js';
import {makeApi} from '../server/sync-api.mjs';
const item=(id='one',extra={})=>({id,title:'酒店押金',body:'退房后查账',trip:'paris',kind:'deposit',amount:'200',currency:'EUR',due:'2026-10-20',done:false,updatedAt:100,...extra});
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const wait=()=>new Promise(r=>setTimeout(r,20));
class Store{data=new Map();async get(k){return structuredClone(this.data.get(k)||null);}async list({prefix}){return {blobs:[...this.data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};}async setJSON(k,v,o={}){if(o.onlyIfNew&&this.data.has(k))throw Object.assign(new Error('exists'),{code:'PRECONDITION_FAILED'});this.data.set(k,structuredClone(v));}async delete(k){this.data.delete(k);}}
test('memo dates, amounts, completion and deletion merge use calendar days without resurrection',()=>{
 const a={schema:1,items:[item()]};assert(core.valid(a));
 for(const change of [{due:'2026-02-30'},{amount:'-1'},{amount:'1e8'},{currency:'<x>'},{secret:'unexpected'},{title:''}])assert(!core.valid({schema:1,items:[item('one',change)]}));
 assert.equal(core.state(item(),'2026-10-19'),'upcoming');assert.equal(core.state(item(),'2026-10-20'),'today');assert.equal(core.state(item(),'2026-10-21'),'overdue');assert.equal(core.state(item('one',{done:true}),'2026-10-21'),'done');
 const b={schema:1,items:[item('two'),item('one',{updatedAt:200,deleted:true})]};const merged=core.merge(a,b);assert.equal(core.live(merged).length,1);assert.equal(core.live(core.merge(a,merged)).length,1);assert(core.same(merged,core.merge(a,merged)));
});
test('memo API isolates accounts, requires same-origin auth, handles atomic conflicts and preserves unrelated vaults',async()=>{
 const storage=new Store(),api=makeApi(storage,{rateLimit:false});
 async function call(path,method='GET',data,cookie='',origin='https://travel.test'){
  const r=await api(new Request('https://travel.test/api/cloud/'+path,{method,headers:{Cookie:cookie,Origin:origin,'X-Travel-Request':'1','Content-Type':'application/json'},body:method==='GET'?undefined:JSON.stringify(data)}));return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],cache:r.headers.get('cache-control')};
 }
 assert.equal((await call('memos')).status,401);
 const a=await call('register','POST',{name:'memoalpha',password:'testpass123'}),b=await call('register','POST',{name:'memobravo',password:'testpass123'});
 const data={accountId:a.body.user.id,baseRevision:0,operationId:'write1',memos:{schema:1,items:[item()]}};
 assert.equal((await call('memos','PUT',data,a.cookie,'https://evil.test')).status,403);
 assert.equal((await call('memos','PUT',data,b.cookie)).status,403,'a switched session cannot upload the previous account notes');
 const saved=await call('memos','PUT',data,a.cookie);assert.equal(saved.status,200);assert.match(saved.cache,/private, no-store/);
 assert.equal((await call('memos','PUT',data,a.cookie)).body.revision,1);
 assert.deepEqual((await call('memos','GET',null,b.cookie)).body.memos,core.blank());
 assert.equal((await call('memos','PUT',{...data,operationId:'old'},a.cookie)).status,409);
 const responses=await Promise.all(['x','y'].map(operationId=>call('memos','PUT',{...data,baseRevision:1,operationId},a.cookie)));assert.deepEqual(responses.map(x=>x.status).sort(),[200,409]);
 assert.equal((await call('memos','PUT',{...data,baseRevision:2,operationId:'bad',memos:{schema:1,items:[item('one',{due:'bad'})]}},a.cookie)).status,400);
 assert.equal((await call('memos','POST',data,a.cookie)).status,405);
 assert.deepEqual((await call('vault','GET',null,a.cookie)).body.vault.records,[]);
 assert(!JSON.stringify((await call('routes')).body).includes('退房后查账'));
 await call('logout','POST',{},a.cookie);assert.equal((await call('memos','GET',null,a.cookie)).status,401);
});
async function page({online=false,seed={},fetch}={}){
 const dom=new JSDOM(await read('dist/memos/index.html'),{url:'https://travel.test/memos/?trip=paris',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
 Object.defineProperty(w.navigator,'onLine',{get:()=>online});w.fetch=fetch||(async()=>{throw Error('offline');});
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 for(const [k,v] of Object.entries(seed))w.localStorage.setItem(k,JSON.stringify(v));
 for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
 for(const name of ['memos-core','memos-store','memos'])w.eval(await read('assets/'+name+'.js'));
 await wait();return {dom,w,$:s=>w.document.querySelector(s)};
}
test('free-text memos save multiline content safely, edit, delete and undo without preset fields',async()=>{
 const {dom,w,$}=await page();try{
  assert.equal($('#memo-form select'),null);assert.equal($('input[type=date]'),null);assert.equal($('[data-filter]'),null);
  $('#memo-add').click();const f=$('#memo-form');
  f.elements.content.value='<img src=x onerror=alert(1)> 随手记\n酒店押金还没退。\n也想记一条朋友推荐的餐厅。';f.dispatchEvent(new w.Event('submit',{cancelable:true}));
  assert.equal($('.memo-card img'),null);assert.match($('.memo-content').textContent,/朋友推荐/);
  $('[data-edit]').click();f.elements.content.value='已联系酒店\n还有别的事想记下来';f.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.match($('.memo-content').textContent,/已联系酒店/);
  $('[data-delete]').click();assert.equal($('.memo-card'),null);$('#memo-undo').click();assert($('.memo-card'));
  const saved=JSON.parse(w.localStorage.getItem('travel-memos:v1:guest'));assert.equal(saved.items[0].body,'已联系酒店\n还有别的事想记下来');assert.equal(saved.items[0].amount,'');assert.equal(saved.items[0].due,'');
  $('#memo-add').click();f.elements.content.value='   ';f.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.match($('#memo-form-error').textContent,/内容/);assert.equal(w.travelMemosStore.value.items.length,1);
 }finally{dom.window.close();}
});
test('earlier structured preview notes retain their amount, date and completed information as text',async()=>{
 const old=item('legacy',{done:true});
 const {dom,w,$}=await page({seed:{'travel-memos:v1:guest':{schema:1,items:[old]}}});try{
  assert.match($('.memo-content').textContent,/EUR 200/);assert.match($('.memo-content').textContent,/2026-10-20/);assert.match($('.memo-content').textContent,/已退回/);
  assert.equal(w.travelMemosStore.value.items[0].kind,'deposit','reading does not migrate or rewrite data');
  $('[data-edit]').click();$('#memo-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  const saved=w.travelMemosStore.value.items[0];assert.equal(saved.kind,'note');assert.match(saved.body,/EUR 200/);assert.match(saved.body,/2026-10-20/);assert.equal(saved.amount,'');
  $('[data-edit]').click();assert.equal($('#memo-form').elements.content.value,saved.body,'repeat editing does not duplicate legacy text');
 }finally{dom.window.close();}
});
test('guest notes never auto-upload; stale account replies never overwrite a newly selected account',async()=>{
 let current={id:'alpha',name:'Alpha'},release,puts=[];
 const fetch=async(url,options={})=>{
  if(url.endsWith('/me'))return {ok:true,json:async()=>({user:current})};
  if(options.method==='PUT'){puts.push(JSON.parse(options.body));return {ok:true,json:async()=>({accountId:current.id,revision:1,memos:JSON.parse(options.body).memos})};}
  if(current.id==='alpha')return new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>({accountId:'alpha',revision:1,memos:{schema:1,items:[item('remotealpha')]}})});});
  return {ok:true,json:async()=>({accountId:current.id,revision:0,memos:core.blank()})};
 };
 const {dom,w}=await page({online:true,seed:{'travel-memos:v1:guest':{schema:1,items:[item('guest')]}},fetch});
 try{assert.equal(puts.length,0);current={id:'bravo',name:'Bravo'};await w.travelMemosStore.connect();release();await wait();assert.equal(w.travelMemosStore.identity.id,'bravo');assert.equal(w.travelMemosStore.value.items.length,0);assert.equal(puts.length,0);assert.equal(w.travelMemosStore.guestCount,1);w.travelMemosStore.importGuest();await w.travelMemosStore.sync();assert.equal(puts[0].memos.items[0].id,'guest');}finally{dom.window.close();}
});

test('automatic recording dates survive edits and undo, with filtering and legacy fallback',async()=>{
 const stamp=Date.parse('2026-10-10T12:00:00Z'),old=item('old',{updatedAt:stamp}),recent=item('recent',{updatedAt:stamp+86400000,createdAt:stamp+86400000,recordedDate:'2026-10-11'});
 const {dom,w,$}=await page({seed:{'travel-memos:v1:guest':{schema:1,items:[old,recent]}}});try{
  const filter=$('#memo-date-filter');assert.equal(filter.options.length,3);assert.equal(w.document.querySelectorAll('.memo-card').length,2);
  filter.value='2026-10-10';filter.dispatchEvent(new w.Event('change'));assert.equal(w.document.querySelectorAll('.memo-card').length,1);
  $('[data-edit]').click();$('#memo-form').elements.content.value='Edited';$('#memo-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  const saved=w.travelMemosStore.value.items.find(x=>x.id==='old');assert.equal(saved.createdAt,stamp);assert.equal(saved.recordedDate,'2026-10-10');assert.equal($('time').dateTime,'2026-10-10');assert.equal(filter.value,'2026-10-10');
  $('[data-delete]').click();assert.equal($('.memo-card'),null);assert.equal(filter.value,'2026-10-10');$('#memo-undo').click();assert.equal($('time').dateTime,'2026-10-10');
  $('#memo-add').click();$('#memo-form').elements.content.value='New today';$('#memo-form').dispatchEvent(new w.Event('submit',{cancelable:true}));assert.equal(filter.value,'');
  const added=w.travelMemosStore.value.items.find(x=>x.body==='New today');assert.equal(added.recordedDate,w.TravelMemos.today());assert(added.createdAt>stamp);assert.equal(w.document.querySelectorAll('.memo-card').length,3);
  assert(!core.valid({schema:1,items:[item('bad',{recordedDate:'2026-02-30'})]}));assert(!core.valid({schema:1,items:[item('bad',{createdAt:101})]}));
 }finally{dom.window.close();}
});

test('dismissed memo drafts resume, successive deletes can both be undone and a stale editor keeps both writers',async()=>{
 const {dom,w,$}=await page();try{
  const form=$('#memo-form'),area=form.elements.content;
  const type=text=>{area.value=text;area.dispatchEvent(new w.Event('input',{bubbles:true}));};
  const save=()=>form.dispatchEvent(new w.Event('submit',{cancelable:true}));
  $('#memo-add').click();type('没有写完的住宿信息');$('#memo-close').click();$('#memo-add').click();
  assert.equal(area.value,'没有写完的住宿信息');save();
  $('[data-edit]').click();const original=w.travelMemosStore.value.items[0];
  w.travelMemosStore.upsert({...original,title:'同行人已修改',body:'同行人已修改'});
  type('我这边补充的内容');save();
  assert.equal(w.travelMemosStore.value.items.length,2);
  assert.match($('#memo-notice').textContent,/另存/);
  $('#memo-add').click();assert.equal(area.value,'');$('#memo-close').click();
  $('[data-delete]').click();$('[data-delete]').click();assert.equal($('.memo-card'),null);
  $('#memo-undo').click();assert.equal($('#memo-undo').hidden,false);$('#memo-undo').click();
  assert.equal(w.document.querySelectorAll('.memo-card').length,2);assert.equal($('#memo-undo').hidden,true);
 }finally{dom.window.close();}
});
