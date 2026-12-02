import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApi} from '../server/sync-api.mjs';
import core from '../assets/expenses-core.js';
const clone=structuredClone;
function setup(options={}){
 const data=new Map();const store={get:async k=>clone(data.get(k)||null),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,clone(v));},delete:async k=>data.delete(k),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})};
 const api=makeApi(store,{rateLimit:false,...options});
 const call=async(path,method='GET',value,cookie='')=>{const r=await api(new Request('https://travel.test/api/cloud/'+path,{method,headers:{Origin:'https://travel.test','X-Travel-Request':'1','Content-Type':'application/json',Cookie:cookie},body:method==='GET'?undefined:JSON.stringify(value||{})}));return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],cache:r.headers.get('cache-control')};};
 const account=async name=>(await call('register','POST',{name,password:'123456'})).cookie;
 return {call,account,data};
}
test('six digit invitation joins one canonical ledger, isolates other data and rejects stale or unauthorized edits',async()=>{
 const {call,account}=setup();const a=await account('owner'),b=await account('guest'),c=await account('third');
 const ledger=core.blank();ledger.people.push({id:'friend',name:'小林'});
 const own={id:'private-trip',title:'冰岛',updatedAt:'2026-09-10',snapshot:{secret:'private itinerary'},history:[],ledger};
 await call('vault','PUT',{baseRevision:0,operationId:'seed',vault:{schema:1,records:[own,{...own,id:'unrelated',title:'私密旅行'}]}},a);
 assert.equal((await call('ledgers')).status,401);
 assert.equal((await call('ledgers/share','POST',{sourceId:own.id,expectedLedger:JSON.stringify(ledger),expectedTitle:own.title},b)).status,400);
 const shared=await call('ledgers/share','POST',{sourceId:own.id,expectedLedger:JSON.stringify(ledger),expectedTitle:own.title},a);assert.equal(shared.status,200);const id=shared.body.record.id;
 assert(!JSON.stringify(shared.body).includes('private itinerary'));assert(!('snapshot' in shared.body.record));
 const invitation=await call('ledgers/'+id+'/invite','POST',{},a);assert.equal(invitation.status,200);assert.match(invitation.body.code,/^\d{6}$/);const code=invitation.body.code;
 assert.equal((await call('ledgers/'+id+'/invite','POST',{},b)).status,403);
 assert.equal((await call('ledgers/join','POST',{code,personId:'missing'},b)).status,400);
 const joined=await call('ledgers/join','POST',{code,personId:'friend'},b);assert.equal(joined.status,200);assert.equal(joined.body.record.ledger.selfId,'friend');assert.equal(joined.body.record.shared.owner,false);assert.equal(joined.body.record.shared.sourceId,null);
 assert.equal((await call('vault','GET',null,b)).body.vault.records.length,0);
 assert.equal((await call('ledgers','GET',null,c)).body.records.length,0);
 let r=joined.body.record;const changed=clone(r);changed.title='共同账本';changed.ledger.budgetCents=100000;changed.ledger.personalBudgetCents=20000;changed.ledger.people.find(p=>p.id==='friend').budgetCents=35000;
 const result=await call('ledgers/'+id,'POST',{baseRevision:r.shared.revision,record:changed},b);assert.equal(result.status,200);
 const owner=(await call('ledgers','GET',null,a)).body.records[0];assert.equal(owner.title,'共同账本');assert.equal(owner.ledger.budgetCents,100000);assert.equal(owner.ledger.selfId,'self');assert.equal(owner.ledger.personalBudgetCents,null);assert.equal(owner.ledger.people.find(p=>p.id==='friend').budgetCents,35000);
 assert.equal((await call('ledgers/'+id,'POST',{baseRevision:r.shared.revision,record:r},a)).status,409);
 assert.equal((await call('ledgers/'+id,'POST',{baseRevision:owner.shared.revision,record:r},c)).status,403);
 const [x,y]=await Promise.all([call('ledgers/'+id,'POST',{baseRevision:owner.shared.revision,record:owner},a),call('ledgers/'+id,'POST',{baseRevision:owner.shared.revision,record:changed},b)]);assert.deepEqual([x.status,y.status].sort(),[200,409]);
 const rotated=await call('ledgers/'+id+'/invite','POST',{reset:true},a);assert.equal(rotated.status,200);assert.notEqual(rotated.body.code,code);assert.equal((await call('ledgers/lookup','POST',{code},c)).status,404);
 assert.equal((await call('ledgers','GET',null,b)).body.records.length,1,'rotation retains existing membership');
 r=(await call('ledgers','GET',null,a)).body.records[0];assert.equal((await call('ledgers/'+id+'/close','POST',{baseRevision:r.shared.revision,title:r.title},b)).status,403);
 assert.equal((await call('ledgers/'+id+'/close','POST',{baseRevision:r.shared.revision,title:r.title},a)).status,200);
 assert.equal((await call('ledgers/join','POST',{code:rotated.body.code,personId:'friend'},c)).status,404);
 assert.equal((await call('ledgers/'+id,'POST',{baseRevision:r.shared.revision,record:r},b)).status,410);
 assert.equal((await call('ledgers','GET',null,b)).body.records[0].shared.closed,true);
});
test('invitation expiry and per-account guessing limit',async()=>{
 let time=Date.now();const {call,account}=setup({now:()=>time,rateLimit:true});const a=await account('expiry');
 const ledger=core.blank(),own={id:'one',title:'一',updatedAt:'today',snapshot:{},history:[],ledger};await call('vault','PUT',{baseRevision:0,operationId:'seed',vault:{schema:1,records:[own]}},a);
 const s=await call('ledgers/share','POST',{sourceId:'one',expectedLedger:JSON.stringify(ledger),expectedTitle:'一'},a);const i=await call('ledgers/'+s.body.record.id+'/invite','POST',{},a);
 time+=8*86400000;assert.equal((await call('ledgers/lookup','POST',{code:i.body.code},a)).status,404);
 for(let n=1;n<=15;n++)assert.equal((await call('ledgers/lookup','POST',{code:'bad'},a)).status,n===15?429:400);
});
