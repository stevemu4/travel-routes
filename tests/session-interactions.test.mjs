import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const approved = () => Response.json({user:{id:'tester',name:'tester'},access:{allowed:true}});

async function gate() {
  const dom = new JSDOM('<html data-session-pending><body><form><input id="draft"></form></body></html>', {
    url:'https://travel.test/faroe/', runScripts:'outside-only', pretendToBeVisual:true, virtualConsole:new VirtualConsole()
  });
  const w = dom.window, requests = [];
  let poll;
  w.AbortSignal=AbortSignal;
  w.setInterval = fn => { poll=fn; return 0; };
  w.fetch = () => new Promise(resolve => requests.push(resolve));
  w.HTMLDialogElement.prototype.showModal = function(){ this.open=true; };
  w.HTMLDialogElement.prototype.close = function(){ this.open=false; };
  w.eval(await read('assets/session-gate.js'));
  await tick();
  return {w, requests, poll:()=>poll(), locked:()=>w.document.documentElement.hasAttribute('data-session-pending'),
    reply:async(response=approved())=>{requests.shift()(response);await tick();}};
}

test('foreground polling preserves input twice, while a response from before pagehide cannot reveal the page', async()=>{
  const f=await gate(), {w}=f;
  try {
    assert(f.locked()); await f.reply();
    const field=w.document.querySelector('#draft');
    field.value='今天的行程'; field.focus(); field.setSelectionRange(2,2);
    for(let i=0;i<2;i++){
      f.poll(); assert(!f.locked()); await f.reply();
      assert.equal(w.document.activeElement,field);assert.equal(field.selectionStart,2);assert.equal(field.value,'今天的行程');
    }
    f.poll();w.dispatchEvent(new w.PageTransitionEvent('pagehide'));
    assert(f.locked());w.dispatchEvent(new w.PageTransitionEvent('pageshow',{persisted:true}));
    await f.reply();assert(f.locked());await f.reply();assert(!f.locked());
    f.poll();await f.reply(new Response(null,{status:401}));assert(f.locked());
  } finally {w.close();}
});

test('connection failure keeps drafts behind the gate and retries in the same document',async()=>{
  const f=await gate(),{w}=f;
  try {
    await f.reply();
    const field=w.document.querySelector('#draft');
    field.value='还没提交';field.focus();f.poll();
    await f.reply(new Response(null,{status:503}));
    const panel=w.document.querySelector('.session-retry'), retry=panel.querySelector('button');
    assert(f.locked());assert(panel.open);assert.equal(w.document.activeElement,retry);
    retry.click(); assert(retry.disabled); assert(f.locked()); await f.reply();
    assert(!f.locked()); assert(!panel.open); assert.equal(field.value,'还没提交'); assert.equal(w.document.activeElement,field);
  } finally {w.close();}
});

test('reselecting login keeps the password, switching clears errors and repeat submits are coalesced',async()=>{
  const dom=new JSDOM(await read('templates/login.html'),{url:'https://travel.test/login/',runScripts:'outside-only'});
  const w=dom.window,$=id=>w.document.getElementById(id),requests=[];
  try {
    w.AbortSignal=AbortSignal;
    w.fetch=path=>path.endsWith('/me')?Promise.resolve(Response.json({user:null})):new Promise(resolve=>requests.push(resolve));
    w.eval(await read('assets/login.js'));
    $('username').value='tester';$('password').value='my-password';$('mode-login').click();
    assert.equal($('password').value,'my-password');
    $('mode-register').click();assert.equal($('username').value,'tester');assert.equal($('password').value,'');
    assert($('mode-recover').hidden);
    $('login-submit').click();assert.equal($('password').getAttribute('aria-invalid'),'true');
    $('password').value='new-password';$('password').dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.equal($('login-error').textContent,'');assert(!$('password').hasAttribute('aria-invalid'));
    $('login-submit').click();$('guest-enter').click();$('mode-login').click();
    assert.equal(requests.length,1);assert($('login-submit').disabled);assert($('password').readOnly);
    requests.shift()(Response.json({error:'请重试'},{status:503}));await tick();
    assert(!$('login-submit').disabled);assert.equal($('password').value,'new-password');
    assert.equal($('login-error').textContent,'请重试');
  } finally {w.close();}
});

test('losing the network while reading locks in place and resumes on reconnect',async()=>{
  const f=await gate(),{w}=f;
  try{
    await f.reply();
    Object.defineProperty(w.navigator,'onLine',{value:false,configurable:true});
    w.dispatchEvent(new w.Event('offline'));
    assert(f.locked());assert.match(w.document.querySelector('.session-retry').textContent,/联网后/);
    Object.defineProperty(w.navigator,'onLine',{value:true});
    w.dispatchEvent(new w.Event('online'));await f.reply();
    assert(!f.locked());assert.equal(w.location.pathname,'/faroe/');
  }finally{w.close();}
});

test('resetting the last foreground draft while offline relocks the page until verification',async()=>{
 const f=await gate(),{w}=f;
 try{
  await f.reply();
  const field=w.document.querySelector('#draft');field.value='待保存';field.dispatchEvent(new w.Event('input',{bubbles:true}));
  Object.defineProperty(w.navigator,'onLine',{value:false,configurable:true});
  w.dispatchEvent(new w.Event('offline'));assert(!f.locked());
  field.form.reset();await tick();assert(f.locked());assert(w.document.querySelector('.session-retry').open);
  Object.defineProperty(w.navigator,'onLine',{value:true});
  w.dispatchEvent(new w.Event('online'));assert(f.locked());await f.reply();assert(!f.locked());
 }finally{w.close();}
});
