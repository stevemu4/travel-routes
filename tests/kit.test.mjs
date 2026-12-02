import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApi} from '../server/sync-api.mjs';
import core from '../assets/expenses-core.js';
import kit from '../assets/kit-core.js';
const clone=structuredClone;
function setup(){
 const data=new Map();const store={get:async k=>clone(data.get(k)||null),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,clone(v));},delete:async k=>data.delete(k),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})};
 const api=makeApi(store,{rateLimit:false});
 const call=async(path,method='GET',value,cookie='')=>{const r=await api(new Request('https://travel.test/api/cloud/'+path,{method,headers:{Origin:'https://travel.test','X-Travel-Request':'1','Content-Type':'application/json',Cookie:cookie},body:method==='GET'?undefined:JSON.stringify(value||{})}));return {status:r.status,body:await r.json(),cache:r.headers.get('cache-control'),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const account=async name=>(await call('register','POST',{name,password:'123456'})).cookie;
 return {call,account,data};
}
const task=(id,text,updatedAt,extra={})=>({id,text,kind:'task',owner:'',due:'',done:false,updatedAt,...extra});

test('kit rules accept the four collections and reject unknown fields, bad keys and oversize content',()=>{
  const value=kit.blank();
  value.checklist.push(task('a','订冰洞',1,{due:'2026-09-23',owner:'选鲜'}));
  value.pack.push({id:'p',stopKey:'d3s8',title:'入住方式',body:'自助入住',updatedAt:2});
  value.contacts.push({id:'c',label:'保险热线',value:'+86 400 000 0000',updatedAt:3});
  value.visits.push({id:'d3s1',at:'2026-10-04T09:12:00.000Z',note:'水帘后面很滑',by:'weizai',updatedAt:4});
  assert.equal(kit.validate(value),true);
  for(const broken of [
    {...value,extra:1},{...value,schema:2},
    {...value,checklist:[{...value.checklist[0],secret:'x'}]},{...value,checklist:[{...value.checklist[0],due:'2026-13-40'}]},{...value,checklist:[{...value.checklist[0],text:'  '}]},
    {...value,checklist:[value.checklist[0],value.checklist[0]]},{...value,checklist:[{...value.checklist[0],updatedAt:0}]},
    {...value,pack:[{...value.pack[0],stopKey:'../etc'}]},{...value,visits:[{...value.visits[0],id:'anything'}]},{...value,visits:[{...value.visits[0],at:'yesterday'}]},
    {...value,pack:Array.from({length:160},(_,i)=>({id:'n'+i,stopKey:'general',title:'t',body:'长'.repeat(2000),updatedAt:1}))},
  ])assert.equal(kit.valid(broken),false);
});

test('merge is per item, last writer wins, deletions travel, and the result converges in any order',()=>{
  const phone=kit.blank(),laptop=kit.blank();
  phone.checklist.push(task('a','订冰洞',10,{done:true}),task('b','装 Parka',5));
  laptop.checklist.push(task('a','订冰洞',7),task('c','下载离线地图',6),{...task('b','装 Parka',9),deleted:true});
  const one=kit.merge(phone,laptop),two=kit.merge(laptop,phone);
  assert(kit.same(one,two));
  assert.equal(one.checklist.find(i=>i.id==='a').done,true);
  assert.equal(one.checklist.find(i=>i.id==='b').deleted,true);
  assert.deepEqual(kit.live(one.checklist).map(i=>i.id),['a','c']);
  assert(kit.same(kit.merge(one,laptop),one),'merging an older copy again changes nothing');
  const old=kit.compact(one,9+91*86400000);assert(!old.checklist.some(i=>i.id==='b'),'old tombstones are dropped');assert(kit.compact(one,9+86400000).checklist.some(i=>i.id==='b'));
});

test('only members of the shared ledger can read or write its kit; stale writes get the newer copy back',async()=>{
  const {call,account,data}=setup();const owner=await account('owner'),friend=await account('friend'),stranger=await account('stranger');
  const ledger=core.blank();ledger.people.push({id:'lin',name:'小林'});
  const own={id:'trip',title:'冰岛',updatedAt:'2026-09-18',sourceRoute:'iceland',snapshot:{},history:[],ledger};
  await call('vault','PUT',{baseRevision:0,operationId:'seed',vault:{schema:1,records:[own]}},owner);
  const id=(await call('ledgers/share','POST',{sourceId:'trip',expectedLedger:JSON.stringify(ledger),expectedTitle:'冰岛'},owner)).body.record.id;
  const code=(await call('ledgers/'+id+'/invite','POST',{},owner)).body.code;
  await call('ledgers/join','POST',{code,personId:'lin'},friend);

  assert.equal((await call('ledgers/'+id+'/kit')).status,401);
  assert.equal((await call('ledgers/'+id+'/kit','GET',null,stranger)).status,403);
  assert.equal((await call('ledgers/'+id+'/kit','PUT',{baseRevision:0,kit:kit.blank()},stranger)).status,403);
  const empty=await call('ledgers/'+id+'/kit','GET',null,friend);
  assert.equal(empty.status,200);assert.equal(empty.body.revision,0);assert.deepEqual(empty.body.kit,kit.blank());assert.match(empty.cache,/private, no-store/);

  const first=kit.blank();first.pack.push({id:'p1',stopKey:'d3s8',title:'确认码',body:'HM-PRIVATE-0001',updatedAt:100});
  const saved=await call('ledgers/'+id+'/kit','PUT',{baseRevision:0,kit:first},owner);assert.equal(saved.status,200);assert.equal(saved.body.revision,1);
  assert.equal((await call('ledgers/'+id+'/kit','GET',null,friend)).body.kit.pack[0].body,'HM-PRIVATE-0001');

  // A second device with a stale base is handed the newer copy so it can merge and retry.
  const mine=kit.blank();mine.checklist.push(task('a','订冰洞',200));
  const stale=await call('ledgers/'+id+'/kit','PUT',{baseRevision:0,kit:mine},friend);
  assert.equal(stale.status,409);assert.equal(stale.body.revision,1);assert.equal(stale.body.kit.pack.length,1);
  const retry=await call('ledgers/'+id+'/kit','PUT',{baseRevision:1,kit:kit.merge(mine,stale.body.kit)},friend);
  assert.equal(retry.status,200);assert.equal(retry.body.kit.pack.length,1);assert.equal(retry.body.kit.checklist.length,1);

  assert.equal((await call('ledgers/'+id+'/kit','PUT',{baseRevision:2,kit:{...kit.blank(),checklist:[{id:'x'}]}},owner)).status,400);
  assert.equal((await call('ledgers/'+id+'/kit','POST',{},owner)).status,405);
  // The kit never leaks into the ledger list, and ledger saves keep working independently.
  const list=await call('ledgers','GET',null,friend);assert(!JSON.stringify(list.body).includes('HM-PRIVATE'));
  const write=await call('ledgers/'+id,'PUT',{baseRevision:list.body.records[0].shared.revision,record:list.body.records[0]},friend);assert.equal(write.status,200);
  assert.equal((await call('ledgers/'+id+'/kit','GET',null,owner)).body.revision,2);

  // History is bounded.
  let revision=2,current=retry.body.kit;
  for(let n=0;n<14;n++){current=clone(current);current.checklist[0]={...current.checklist[0],done:n%2===0,updatedAt:300+n};const r=await call('ledgers/'+id+'/kit','PUT',{baseRevision:revision,kit:current},owner);assert.equal(r.status,200);revision=r.body.revision;}
  assert([...data.keys()].filter(k=>k.startsWith('shared-kits/'+id+'/')).length<=10);

  // Closing the ledger closes the kit.
  const latest=(await call('ledgers','GET',null,owner)).body.records[0];
  await call('ledgers/'+id+'/close','POST',{baseRevision:latest.shared.revision,title:'冰岛'},owner);
  assert.equal((await call('ledgers/'+id+'/kit','GET',null,friend)).status,410);
});
