import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApi} from '../server/sync-api.mjs';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as merge from '../assets/sync-merge.js';

async function fixture({rateLimit=false}={}){
  const data=new Map();let clock=Date.now();
  const store={get:async key=>structuredClone(data.get(key)||null),setJSON:async(key,value,options={})=>{if(options.onlyIfNew&&data.has(key))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(key,structuredClone(value));},delete:async key=>data.delete(key),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})};
  let api=makeApi(store,{now:()=>clock,rateLimit:false});
  const call=async(path,{method='GET',body,cookie='',origin='https://travel.test'}={})=>{
    const response=await api(new Request('https://travel.test/api/cloud/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json','X-Travel-Request':'1',Cookie:cookie},body:method==='GET'?undefined:JSON.stringify(body)}));
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0],cache:response.headers.get('cache-control')};
  };
  const owner=await call('register',{method:'POST',body:{name:'owner',password:'owner-password'}});
  const member=await call('register',{method:'POST',body:{name:'member',password:'member-password'}});
  api=makeApi(store,{now:()=>clock,rateLimit,adminNames:['owner']});
  const issue=(name='member',cookie=owner.cookie)=>call('admin/reset-code',{method:'POST',body:{name},cookie});
  const recover=(recoveryCode,name='member')=>call('recover',{method:'POST',body:{name,password:'updated-password',recoveryCode}});
  return {data,call,owner,member,issue,recover,advance:ms=>{clock+=ms;},setAdmins:adminNames=>{api=makeApi(store,{now:()=>clock,rateLimit,adminNames});}};
}
test('administrator reset code is private, single use, and preserves the vault while revoking old credentials',async()=>{
  const f=await fixture();
  const record={id:'trip',title:'Original trip',updatedAt:'today',snapshot:{note:'private'},history:[]};
  await f.call('vault',{method:'PUT',cookie:f.member.cookie,body:{baseRevision:0,operationId:'original',vault:{schema:1,records:[record]}}});
  const issued=await f.issue();assert.equal(issued.status,200);assert.match(issued.cache,/private, no-store/);assert.match(issued.body.resetCode,/^reset_[a-zA-Z0-9_-]{43}$/);
  assert(!JSON.stringify([...f.data.values()]).includes(issued.body.resetCode),'plaintext reset codes must never be stored');
  assert.equal((await f.call('login',{method:'POST',body:{name:'member',password:'member-password'}})).status,200,'issuing alone does not change credentials');
  const results=await Promise.all([f.recover(issued.body.resetCode),f.recover(issued.body.resetCode)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,401]);
  const reset=results.find(r=>r.status===200);assert(reset.body.recoveryCode);assert.notEqual(reset.body.recoveryCode,f.member.body.recoveryCode);
  assert.equal((await f.call('vault',{cookie:f.member.cookie})).status,401);
  assert.equal((await f.call('login',{method:'POST',body:{name:'member',password:'member-password'}})).status,401);
  assert.equal((await f.call('login',{method:'POST',body:{name:'member',password:'updated-password'}})).status,200);
  assert.deepEqual((await f.call('vault',{cookie:reset.cookie})).body.vault.records,[record]);
  assert.equal((await f.recover(f.member.body.recoveryCode)).status,401);
  const users=await f.call('admin/users',{cookie:f.owner.cookie});assert.doesNotMatch(JSON.stringify(users.body),/codeHash|resetCode|recoveryHash|Original trip/);
  assert.equal((await f.recover(reset.body.recoveryCode)).status,200,'the replacement permanent recovery code works');
});
test('reset issue checks authorization, target, disabled state and same-origin protection',async()=>{
  const f=await fixture();
  assert.equal((await f.issue('member','')).status,401);
  assert.equal((await f.issue('member',f.member.cookie)).status,403);
  assert.equal((await f.issue('owner')).status,403);
  assert.equal((await f.issue('missing')).status,404);
  assert.equal((await f.issue('../member')).status,400);
  assert.equal((await f.call('admin/reset-code',{method:'POST',body:{name:'member'},cookie:f.owner.cookie,origin:'https://evil.test'})).status,403);
  await f.call('admin/status',{method:'POST',body:{name:'member',disabled:true},cookie:f.owner.cookie});
  assert.equal((await f.issue()).status,403);
});
test('expiry, reissue, wrong accounts and changed credentials invalidate temporary codes',async()=>{
  const f=await fixture();let code=(await f.issue()).body.resetCode;
  assert.equal((await f.recover(code,'owner')).status,401);
  const next=(await f.issue()).body.resetCode;assert.equal((await f.recover(code)).status,401);
  f.advance(30*60*1000);assert.equal((await f.recover(next)).status,401,'the exact expiry boundary is rejected');
  code=(await f.issue()).body.resetCode;
  assert.equal((await f.recover(f.member.body.recoveryCode)).status,200);
  assert.equal((await f.recover(code)).status,401);
  code=(await f.issue()).body.resetCode;
  await f.call('admin/status',{method:'POST',body:{name:'member',disabled:true},cookie:f.owner.cookie});
  await f.call('admin/status',{method:'POST',body:{name:'member',disabled:false},cookie:f.owner.cookie});
  assert.equal((await f.recover(code)).status,401,'reenabling an account must not revive an earlier code');
});
test('reset code issuance is rate limited',async()=>{
  const f=await fixture({rateLimit:true});
  for(let i=0;i<15;i++)assert.equal((await f.issue()).status,200);
  assert.equal((await f.issue()).status,429);
});
test('a code issued before promotion cannot reset a newly privileged administrator',async()=>{
  const f=await fixture(),code=(await f.issue()).body.resetCode;
  f.setAdmins(['owner','member']);assert.equal((await f.recover(code)).status,401);
});
test('admin reset UI confirms, renders once, clears on close and ignores a late response after account switching',async()=>{
  const html=await readFile(new URL('../dist/admin/index.html',import.meta.url),'utf8');
  assert.match(html,/porcelain-ui\.css/);
  const dom=new JSDOM(html,{url:'https://travel.test/admin/',runScripts:'outside-only'}),w=dom.window,get=id=>w.document.getElementById(id);w.AbortSignal=AbortSignal;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  let posts=0,delay=false,release;const code='reset_'+'x'.repeat(43);
  w.fetch=async(url,options)=>{if(options.method==='POST'){posts++;if(delay)return new Promise(r=>release=r);return new Response(JSON.stringify({name:'member',resetCode:code,expiresAt:new Date(Date.now()+1800000).toISOString()}));}return new Response(JSON.stringify({users:[{id:'b',name:'member',role:'user',createdAt:1,tripCount:1,expenseCount:3,disabled:false}],nextCursor:null}));};
  const tick=()=>new Promise(r=>setTimeout(r,0));
  try{
    w.eval(await readFile(new URL('../assets/admin.js',import.meta.url),'utf8'));
    w.dispatchEvent(new w.CustomEvent('travel-account-state',{detail:{id:'a',role:'admin'}}));await tick();
    get('ad-users').querySelector('[data-action=reset]').click();assert(get('ad-confirm').open);assert.equal(posts,0);
    get('ad-confirm-cancel').click();assert.equal(posts,0);
    get('ad-users').querySelector('[data-action=reset]').click();await get('ad-confirm-submit').onclick();assert.equal(posts,1);assert.equal(get('ad-reset-code').textContent,code);assert(get('ad-reset-result').open);
    get('ad-reset-done').click();assert.equal(get('ad-reset-code').textContent,'');assert(!get('ad-reset-result').open);
    delay=true;get('ad-users').querySelector('[data-action=reset]').click();const pending=get('ad-confirm-submit').onclick();await tick();
    w.dispatchEvent(new w.Event('travel-account-switched'));release(new Response(JSON.stringify({name:'member',resetCode:code,expiresAt:new Date(Date.now()+1800000).toISOString()})));await pending;
    assert.equal(get('ad-reset-code').textContent,'');assert(!get('ad-reset-result').open);assert(get('ad-content').hidden);
  }finally{dom.window.close();}
});
test('admin account client checks its session without fetching or syncing private vaults',async()=>{
  const dom=new JSDOM(await readFile(new URL('../dist/admin/index.html',import.meta.url),'utf8'),{url:'https://travel.test/admin/',runScripts:'outside-only'}),w=dom.window;
  const requests=[];w.AbortController=AbortController;w.testMerge=merge;w.travelSyncBridge={switchAccount(){},getGuestRecords:()=>[]};
  w.fetch=async url=>{requests.push(url);return new Response(JSON.stringify({user:{id:'admin',name:'owner',role:'admin'}}));};
  try{
    const source=(await readFile(new URL('../assets/cloud.js',import.meta.url),'utf8')).replace("import {mergeRecords,sameRecord} from './sync-merge.js';","const {mergeRecords,sameRecord}=window.testMerge;");
    await w.eval('(async()=>{'+source+'})()');assert.deepEqual(requests,['/api/cloud/me']);assert.match(w.document.getElementById('cloud-status').textContent,/管理账号/);
    w.dispatchEvent(new w.Event('travel-local-change'));await new Promise(r=>setTimeout(r,0));assert.deepEqual(requests,['/api/cloud/me']);
  }finally{dom.window.close();}
});
