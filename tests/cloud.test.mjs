import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApi} from '../server/sync-api.mjs';
import {mergeRecords,sameRecord} from '../assets/sync-merge.js';
const clone=v=>structuredClone(v);
class Store{
  data=new Map();
  async get(key){return this.data.has(key)?clone(this.data.get(key)):null;}
  async setJSON(key,value,options={}){if(options.onlyIfNew&&this.data.has(key))throw Object.assign(new Error('Exists'),{code:'PRECONDITION_FAILED'});this.data.set(key,clone(value));}
  async list({prefix}){return {blobs:[...this.data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};}
  async delete(key){this.data.delete(key);}
}
const record=(title='冰岛')=>({id:'trip-1',title,updatedAt:'2026-09-07',snapshot:{selected:'slow',form:{},dayStates:[]},history:[]});
test('three-way merge preserves concurrent edits, independent trips, and ignores navigation-only edits',()=>{
  const base=record(),local={...record('本机'),updatedAt:'local'},remote=record('另一台');
  const merged=mergeRecords([base],[local],[remote],()=> 'conflict-copy');
  assert.equal(merged.records.length,2);assert.equal(merged.records[0].title,'另一台');assert.match(merged.records[1].title,/本机/);assert.deepEqual(merged.conflicts,[{original:'trip-1',copy:'conflict-copy'}]);
  assert.equal(mergeRecords([base],[base],[remote]).records[0].title,'另一台');
  assert.equal(mergeRecords([base],[local],[base]).records[0].title,'本机');
  assert.deepEqual(mergeRecords([base],[],[base]).records,[]);
  assert.deepEqual(mergeRecords([base],[base],[]).records,[]);
  assert.equal(mergeRecords([base],[],[remote]).records[0].title,'另一台');
  assert.equal(mergeRecords([base],[local],[],()=> 'preserved-edit').records[0].id,'preserved-edit');
  assert(sameRecord(base,{...base,updatedAt:'later',snapshot:{...base.snapshot,screen:'tr-day-view',activeDay:2}}));
  assert.equal(mergeRecords([], [{...base,id:'first'}],[{...base,id:'second'}]).records.length,2);
});
test('private accounts, HttpOnly sessions, atomic revision conflicts, retry, and recovery',async()=>{
  const store=new Store();const api=makeApi(store,{rateLimit:false});
  async function request(path,method='GET',value,session='',origin='https://travel.test'){
    const response=await api(new Request('https://travel.test/api/cloud/'+path,{method,headers:{Origin:origin,'X-Travel-Request':'1','Content-Type':'application/json',Cookie:session},body:method==='GET'?undefined:JSON.stringify(value||{})}));
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie'),cache:response.headers.get('cache-control')};
  }
  assert.equal((await request('vault')).status,401);
  assert.equal((await request('register','POST',{name:'alpha',password:'long-password-123'},'','https://evil.test')).status,403);
  const a=await request('register','POST',{name:'alpha',password:'long-password-123'});assert.equal(a.status,200);assert.match(a.cookie,/HttpOnly; Secure; SameSite=Strict/);assert(a.body.recoveryCode);const cookieA=a.cookie.split(';')[0];
  const b=await request('register','POST',{name:'bravo',password:'long-password-123'});const cookieB=b.cookie.split(';')[0];assert.notEqual(a.body.user.id,b.body.user.id);
  assert.equal((await request('register','POST',{name:'alpha',password:'long-password-123'})).status,409);
  assert.equal((await request('login','POST',{name:'alpha',password:'wrong-password-12'})).status,401);
  const vault={schema:1,records:[record()]};
  const [one,two]=await Promise.all([request('vault','PUT',{baseRevision:0,operationId:'one',vault},cookieA),request('vault','PUT',{baseRevision:0,operationId:'two',vault:{schema:1,records:[record('other')]}},cookieA)]);
  assert.deepEqual([one.status,two.status].sort(),[200,409]);
  const latest=await request('vault','GET',null,cookieA);assert.equal(latest.body.revision,1);assert.match(latest.cache,/no-store/);
  assert.equal((await request('vault','GET',null,cookieB)).body.vault.records.length,0);
  const secondSession=await request('login','POST',{name:'alpha',password:'long-password-123'});assert.equal((await request('vault','GET',null,secondSession.cookie.split(';')[0])).body.revision,1);
  const retry=await request('vault','PUT',{baseRevision:0,operationId:one.status===200?'one':'two',vault},cookieA);assert.equal(retry.status,200);assert.equal(retry.body.revision,1);
  assert.equal((await request('recover','POST',{name:'alpha',password:'a-new-password-12',recoveryCode:'invalid'})).status,401);
  const reset=await request('recover','POST',{name:'alpha',password:'a-new-password-12',recoveryCode:a.body.recoveryCode});assert.equal(reset.status,200);assert.notEqual(reset.body.recoveryCode,a.body.recoveryCode);assert.equal((await request('vault','GET',null,cookieA)).status,401);
  const cookieReset=reset.cookie.split(';')[0];assert.equal((await request('vault','GET',null,cookieReset)).body.revision,1);await request('logout','POST',{},cookieReset);assert.equal((await request('vault','GET',null,cookieReset)).status,401);
});
test('authentication throttles repeated attempts',async()=>{
  const api=makeApi(new Store());for(let n=0;n<16;n++){const result=await api(new Request('https://travel.test/api/cloud/login',{method:'POST',headers:{Origin:'https://travel.test','Content-Type':'application/json','X-Travel-Request':'1'},body:JSON.stringify({name:'missing',password:'long-password-123'})}));assert.equal(result.status,n<15?401:429);}
});
test('EdgeOne public host validates CSRF despite its internal Request URL',async()=>{
  const api=makeApi(new Store(),{rateLimit:false});
  async function attempt(origin,host='travel.auspex-ai.cn'){
    return api(new Request('http://internal:9000/api/cloud/logout',{method:'POST',headers:{Origin:origin,'eo-pages-host':host,'Content-Type':'application/json','X-Travel-Request':'1'},body:'{}'}));
  }
  assert.equal((await attempt('https://travel.auspex-ai.cn')).status,200);
  assert.equal((await attempt('https://evil.test')).status,403);
  assert.equal((await attempt('https://evil.test','evil.test')).status,403);
  assert.equal((await attempt('http://travel.auspex-ai.cn')).status,403);
  assert.equal((await attempt('https://travel-routes-dpm3y1mz5i7t.edgeone.dev','travel-routes-dpm3y1mz5i7t.edgeone.dev')).status,200);
});
test('EdgeOne parsed-body adapter uses raw bytes and enforces the size limit',async()=>{
  const api=makeApi(new Store(),{rateLimit:false});
  const payload={name:'adapter',password:'long-password-123'};
  function request(bytes){
    const request=new Request('http://internal:9000/api/cloud/register',{method:'POST',headers:{Origin:'https://travel.auspex-ai.cn','eo-pages-host':'travel.auspex-ai.cn','Content-Type':'application/json','X-Travel-Request':'1'},body:JSON.stringify(payload)});
    Object.defineProperty(request,'body',{get:()=>payload});request._rawBodyBuffer=bytes;return request;
  }
  assert.equal((await api(request(Buffer.from(JSON.stringify(payload))))).status,200);
  assert.equal((await api(request(Buffer.alloc(2*1024*1024+1)))).status,413);
  assert.equal((await api(request(Buffer.from('bad json')))).status,400);
});
