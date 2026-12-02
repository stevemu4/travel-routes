import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApi} from '../server/sync-api.mjs';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

function fixture(){
  const data=new Map();const store={get:async key=>structuredClone(data.get(key)||null),setJSON:async(key,value,options={})=>{if(options.onlyIfNew&&data.has(key))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(key,structuredClone(value));},delete:async key=>data.delete(key),list:async({prefix,limit=Infinity,cursor})=>{const all=[...data.keys()].filter(k=>k.startsWith(prefix)).sort(),start=Number(cursor||0),keys=all.slice(start,start+limit);return {blobs:keys.map(key=>({key})),...(start+keys.length<all.length?{cursor:String(start+keys.length)}:{})};}};
  const request=api=>async(path,method='GET',body,cookie='',origin='https://travel.test')=>{
    const response=await api(new Request('https://travel.test/api/cloud/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json','X-Travel-Request':'1',Cookie:cookie},body:method==='GET'?undefined:JSON.stringify(body)}));
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0],cache:response.headers.get('cache-control')};
  };
  return {store,data,request};
}
test('six-character passwords register/login/recover; five and overlong passwords are rejected',async()=>{
  const f=fixture(),request=f.request(makeApi(f.store,{rateLimit:false}));
  assert.equal((await request('register','POST',{name:'shortpass',password:'12345'})).status,400);
  assert.equal((await request('register','POST',{name:'longpass',password:'x'.repeat(129)})).status,400);
  const account=await request('register','POST',{name:'sixpass',password:'123456'});assert.equal(account.status,200);
  assert.equal((await request('login','POST',{name:'sixpass',password:'123456'})).status,200);
  assert.equal((await request('recover','POST',{name:'sixpass',password:'abc123',recoveryCode:account.body.recoveryCode})).status,200);
  assert.equal((await request('login','POST',{name:'sixpass',password:'abc123'})).status,200);
  assert.equal((await request('vault','GET',null,account.cookie)).status,401);
});
test('only the configured existing owner can administer accounts; disable revokes sessions without deleting records',async()=>{
  const f=fixture(),before=f.request(makeApi(f.store,{rateLimit:false}));
  const owner=await before('register','POST',{name:'cola',password:'123456'});
  const member=await before('register','POST',{name:'member',password:'123456',role:'admin'});
  const request=f.request(makeApi(f.store,{rateLimit:false,adminNames:['cola']}));
  assert.equal((await request('me','GET',null,owner.cookie)).body.user.role,'admin');
  assert.equal((await request('me','GET',null,member.cookie)).body.user.role,'user');
  assert.equal((await request('admin/users')).status,401);
  assert.equal((await request('admin/users','GET',null,member.cookie)).status,403);
  assert.equal((await request('admin/status','POST',{name:'cola',disabled:true},owner.cookie)).status,403);
  assert.equal((await request('admin/status','POST',{name:'member',disabled:true},member.cookie)).status,403);
  assert.equal((await request('admin/status','POST',{name:'member',disabled:true},owner.cookie,'https://evil.test')).status,403);
  const record={id:'trip',title:'Private holiday',updatedAt:'today',snapshot:{},history:[]};
  assert.equal((await request('vault','PUT',{baseRevision:0,operationId:'create',vault:{schema:1,records:[record]}},member.cookie)).status,200);
  const list=await request('admin/users','GET',null,owner.cookie);assert.equal(list.status,200);assert.match(list.cache,/private, no-store/);
  assert.equal(list.body.users.find(u=>u.name==='member').tripCount,1);
  assert.doesNotMatch(JSON.stringify(list.body),/passwordHash|recoveryHash|authVersion|salt|Private holiday/);
  assert.equal((await request('admin/status','POST',{name:'member',disabled:true},owner.cookie)).status,200);
  assert.equal((await request('vault','GET',null,member.cookie)).status,401);
  assert.equal((await request('login','POST',{name:'member',password:'123456'})).status,403);
  assert.equal((await request('recover','POST',{name:'member',password:'abcdef',recoveryCode:member.body.recoveryCode})).status,403);
  assert.equal((await request('admin/status','POST',{name:'member',disabled:false},owner.cookie)).status,200);
  assert.equal((await request('vault','GET',null,member.cookie)).status,401,'reenabling must not resurrect old sessions');
  const fresh=await request('login','POST',{name:'member',password:'123456'});assert.equal(fresh.status,200);
  assert.equal((await request('vault','GET',null,fresh.cookie)).body.vault.records[0].title,'Private holiday');
  const missing=f.request(makeApi(fixture().store,{rateLimit:false,adminNames:['cola']}));
  assert.equal((await missing('register','POST',{name:'cola',password:'123456'})).status,403);
});
test('admin lists accounts in bounded pages',async()=>{
  const f=fixture(),before=f.request(makeApi(f.store,{rateLimit:false}));const owner=await before('register','POST',{name:'cola',password:'123456'});
  for(let i=0;i<25;i++)f.data.set('users/test'+i,{id:'test'+i,name:'person'+i,createdAt:1});
  const request=f.request(makeApi(f.store,{rateLimit:false,adminNames:['cola']}));
  const page=await request('admin/users','GET',null,owner.cookie);assert.equal(page.body.users.length,20);assert(page.body.nextCursor);
  const next=await request('admin/users?cursor='+page.body.nextCursor,'GET',null,owner.cookie);assert.equal(next.body.users.length,6);
});
test('admin UI requires administrator state, confirms changes, and clears data on account switch',async()=>{
  const html=await readFile(new URL('../dist/admin/index.html',import.meta.url),'utf8');
  const dom=new JSDOM(html,{url:'https://travel.test/admin/',runScripts:'outside-only'});
  const w=dom.window,get=id=>w.document.getElementById(id);w.AbortSignal=AbortSignal;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const requests=[];let disabled=false,release;
  w.fetch=async(url,options={})=>{requests.push({url,method:options.method,data:options.body});if(options.method==='POST'){disabled=JSON.parse(options.body).disabled;return new Response('{}');}if(release===true)return new Promise(resolve=>{release=resolve;});return new Response(JSON.stringify({users:[{id:'a',name:'cola',role:'admin',createdAt:1,tripCount:0,expenseCount:0},{id:'b',name:'<member>',role:'user',createdAt:1,tripCount:2,expenseCount:3,disabled}],nextCursor:null}));};
  const tick=()=>new Promise(r=>setTimeout(r,0));
  try{
    w.eval(await readFile(new URL('../assets/admin.js',import.meta.url),'utf8'));
    w.dispatchEvent(new w.CustomEvent('travel-account-state',{detail:{id:'b',role:'user'}}));assert.equal(requests.length,0);assert(get('ad-content').hidden);
    w.dispatchEvent(new w.CustomEvent('travel-account-state',{detail:{id:'a',role:'admin'}}));await tick();assert.equal(get('ad-content').hidden,false);assert.equal(get('ad-users').querySelector('member'),null);
    get('ad-users').querySelector('button').click();assert(get('ad-confirm').open);assert.equal(requests.filter(r=>r.method==='POST').length,0);
    get('ad-confirm-cancel').click();assert.equal(requests.filter(r=>r.method==='POST').length,0);
    get('ad-users').querySelector('button').click();await get('ad-confirm-submit').onclick();assert(disabled);assert.equal(requests.filter(r=>r.method==='POST').length,1);
    release=true;get('ad-refresh').click();await tick();w.dispatchEvent(new w.Event('travel-account-switched'));assert.equal(get('ad-users').textContent,'');assert(get('ad-content').hidden);
    release(new Response(JSON.stringify({users:[{name:'stale private data'}]})));await tick();assert.equal(get('ad-users').textContent,'');
  }finally{dom.window.close();}
});
