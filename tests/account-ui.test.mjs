import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {makeApi} from '../server/sync-api.mjs';
import * as merge from '../assets/sync-merge.js';

const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
async function setup({delayMe=false}={}){
  const dom=new JSDOM(await read('dist/expenses/index.html'),{url:'https://travel.test/expenses/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,objects=new Map(),requests=[];let cookie='',releaseMe,clipboard='';
  const api=makeApi({get:async k=>structuredClone(objects.get(k)||null),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&objects.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});objects.set(k,structuredClone(v));},delete:async k=>objects.delete(k),list:async({prefix})=>({blobs:[...objects.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})},{rateLimit:false});
  Object.defineProperty(w,'crypto',{value:webcrypto});Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{clipboard=text;}}});
  w.TextEncoder=TextEncoder;w.AbortController=AbortController;w.structuredClone=structuredClone;w.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.fetch=async(path,options={})=>{
    requests.push(path);if(delayMe&&path.endsWith('/me'))return new Promise(resolve=>{releaseMe=()=>resolve(new Response(JSON.stringify({user:null})));});
    const headers=new Headers(options.headers);headers.set('Origin','https://travel.test');headers.set('Cookie',cookie);
    const response=await api(new Request('https://travel.test'+path,{...options,headers}));
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];return response;
  };
  w.eval(await read('assets/expenses-core.js'));for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  w.eval(await read('assets/expenses.js'));w.testMerge=merge;
  const source=(await read('assets/cloud.js')).replace("import {mergeRecords,sameRecord} from './sync-merge.js';","const {mergeRecords,sameRecord}=window.testMerge;");
  const ready=w.eval('(async()=>{'+source+'})()');if(!delayMe)await ready;else await new Promise(resolve=>setTimeout(resolve,0));
  const get=id=>w.document.getElementById(id),click=id=>get(id).click();
  return {w,dom,get,click,ready,requests,releaseMe:()=>releaseMe(),clipboard:()=>clipboard,submit:()=>get('account-form').onsubmit({preventDefault(){}})};
}

test('account modal validates before requests, registers, copies recovery code and switches sessions',async()=>{
  const ui=await setup();const {w,get,click,submit}=ui;
  try{
    assert(get('account-open').closest('.ex-header'));
    click('account-open');assert(get('account-dialog').open);assert.equal(w.document.activeElement.id,'account-username');
    click('account-register');assert.equal(get('account-register').getAttribute('aria-pressed'),'true');
    get('account-username').value='中文';get('account-password').value='short';const before=ui.requests.length;await submit();assert.equal(ui.requests.length,before);assert.match(get('account-error').textContent,/账号名/);
    get('account-username').value=' Travel_UI ';await submit();assert.equal(ui.requests.length,before);assert.match(get('account-error').textContent,/6–128/);
    get('account-password').value='travel-ui-password';click('account-show-password');assert.equal(get('account-password').type,'text');click('account-show-password');assert.equal(get('account-password').type,'password');
    await submit();assert.equal(get('account-error').textContent,'');assert.equal(get('account-form').hidden,true);assert.equal(get('recovery-result').hidden,false);assert.match(get('account-open').textContent,/travel_ui/);
    const recovery=get('recovery-code').textContent;assert(recovery.length>20);click('recovery-copy');await new Promise(r=>setTimeout(r,0));assert.equal(ui.clipboard(),recovery);assert.match(get('recovery-copy-status').textContent,/已复制/);
    click('recovery-done');assert(!get('account-dialog').open);assert.equal(get('recovery-code').textContent,'');
    click('account-open');assert(get('account-dialog').open);assert.equal(get('account-form').hidden,true);assert.equal(get('account-session').hidden,false);
    click('account-switch');assert.equal(get('account-form').hidden,false);assert.equal(get('account-login-mode').getAttribute('aria-pressed'),'true');
    await get('account-logout').onclick();assert(!get('account-dialog').open);assert.equal(get('account-open').textContent,'登录 / 注册');
    click('account-open');click('account-recover');assert.equal(get('recovery-field').hidden,false);assert.equal(get('account-password').autocomplete,'new-password');
    get('account-username').value='travel_ui';get('account-password').value='updated-travel-password';await submit();assert.match(get('account-error').textContent,/恢复码/);
    get('account-recovery').value=recovery;await submit();assert.equal(get('account-error').textContent,'');assert.equal(get('recovery-result').hidden,false);assert.notEqual(get('recovery-code').textContent,recovery);
    click('recovery-done');await get('account-logout').onclick();click('account-open');get('account-password').value='updated-travel-password';await submit();assert(!get('account-dialog').open);assert.match(get('cloud-status').textContent,/已同步/);await get('account-logout').onclick();
  }finally{domClose(ui);}
});

test('a late signed-out session probe cannot overwrite a newer login',async()=>{
  const ui=await setup({delayMe:true});try{
    ui.click('account-register');ui.get('account-username').value='late_probe';ui.get('account-password').value='long-travel-password';await ui.submit();
    assert.match(ui.get('cloud-status').textContent,/已同步/);ui.releaseMe();await ui.ready;
    assert.match(ui.get('account-open').textContent,/late_probe/);assert.match(ui.get('cloud-status').textContent,/已同步/);await ui.get('account-logout').onclick();
  }finally{domClose(ui);}
});
function domClose(ui){ui.dom.window.close();}
