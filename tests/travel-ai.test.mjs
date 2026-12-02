import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {makeApi} from '../server/sync-api.mjs';
import {aiConfig,meterUsage,proposalDays} from '../server/travel-ai.mjs';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const digest=s=>createHash('sha256').update(s).digest('hex');
async function fixture(overrides={}){
  const data=new Map();const store={get:async k=>structuredClone(data.get(k)||null),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error('conflict'),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},delete:async k=>data.delete(k)};
  let time=Date.parse('2026-09-30T03:00:00Z'),calls=0,reply={summary:'晚一点出发',warnings:[],operations:[{type:'update-day',day:0,fields:{start:'10:00'}}]},fetcher;
  const config={...aiConfig({}),key:'test-key-not-public',rates:{input:1,cached:0.1,output:2},...overrides};
  const fetchImpl=async(url,options)=>{calls++;assert.equal(url,'https://api.deepseek.com/chat/completions');assert.equal(options.redirect,'error');if(fetcher)return fetcher(url,options);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(reply)}}],usage:{prompt_tokens:1000,completion_tokens:100,prompt_cache_hit_tokens:200}});};
  const api=makeApi(store,{now:()=>time,rateLimit:false,adminNames:['owner','admin2'],aiOptions:{config,fetchImpl}});
  for(const name of ['owner','admin2','friend']){const id='user-'+name;const authVersion='auth-'+name;data.set('users/'+digest(name),{id,name,authVersion});data.set('sessions/'+digest(name.padEnd(43,'x')),{userId:id,accountKey:digest(name),authVersion,expiresAt:time+86400000});}
  const call=async(path,{method='GET',body,user='owner',origin='https://preview.test',host='preview.test'}={})=>{const r=await api(new Request('https://'+host+'/api/cloud/'+path,{method,headers:{Origin:origin,Cookie:user?'__Host-travel_session='+user.padEnd(43,'x'):'','Content-Type':'application/json','X-Travel-Request':'1'},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,data:await r.json(),cache:r.headers.get('cache-control')};};
  let seq=0;const propose=(options={})=>call('routes/iceland/ai/propose',{method:'POST',body:{baseRevision:0,instruction:'第一天10点出发',lockStays:true,operationId:'operation-'+(++seq),...options}});
  return {data,store,call,propose,config,get calls(){return calls;},setReply:r=>reply=r,setFetch:f=>fetcher=f,tick:n=>time+=n};
}
test('AI auth, CSRF and missing configuration never call a paid model; secrets stay server side',async()=>{
  const f=await fixture();const payload={baseRevision:0,instruction:'change',operationId:'request-00001',lockStays:true};
  for(const [user,status] of [['',401],['friend',403]]){
    for(const path of ['ai/status','admin/ai-usage'])assert.equal((await f.call(path,{user})).status,status);
    assert.equal((await f.call('routes/iceland/ai/propose',{method:'POST',user,body:payload})).status,status);
  }
  assert.equal((await f.call('routes/iceland/ai/propose',{method:'POST',origin:'https://evil.test',body:payload})).status,403);
  const c=await f.call('ai/status');assert.doesNotMatch(JSON.stringify(c),/test-key/);assert.match(c.cache,/private, no-store/);
  const off=await fixture({key:''});assert.equal((await off.propose()).status,503);assert.equal(off.calls,0);assert.equal(f.calls,0);
});
test('AI proposal is read-only until confirmation; conditional apply is idempotent and undo preserves history',async()=>{
  const f=await fixture(),before=(await f.call('routes/iceland')).data;
  const proposal=await f.propose();assert.equal(proposal.status,200);assert.ok(proposal.data.changes.length);assert.equal((await f.call('routes/iceland')).data.revision,0);
  assert.equal((await f.call('routes/iceland/ai/apply',{method:'POST',user:'admin2',body:{proposalId:proposal.data.id}})).status,404);
  const apply=()=>f.call('routes/iceland/ai/apply',{method:'POST',body:{proposalId:proposal.data.id,days:[]}});
  assert.equal((await apply()).data.revision,1);assert.equal((await apply()).data.revision,1);
  const saved=(await f.call('routes/iceland')).data;assert.equal(saved.days[0].start,'10:00');
  assert.equal((await f.call('routes/iceland',{host:'travel.auspex-ai.cn'})).data.revision,0);
  const restored=await f.call('routes/iceland',{method:'POST',body:{baseRevision:1,restoreRevision:0,operationId:'undo-ai-00001'}});assert.deepEqual(restored.data.days,before.days);
  const usage=await f.call('admin/ai-usage');assert.equal(usage.data.totals.calls,1);assert.equal(usage.data.totals.input,1000);assert.equal(usage.data.records[0].appliedRevision,1);assert.doesNotMatch(JSON.stringify(usage),/test-key|第一天10点出发|auth-owner/);
});
test('a title-only AI edit preserves every original stop through proposal and apply',async()=>{
  const f=await fixture(),before=(await f.call('routes/iceland')).data;
  f.setReply({summary:'改当天标题',warnings:[],operations:[{type:'update-day',day:2,fields:{t:'南岸慢游'}}]});
  const proposal=await f.propose();assert.equal(proposal.status,200);
  assert.deepEqual(proposal.data.changes.map(c=>c.day),[2]);
  assert.deepEqual(proposal.data.changes[0].before.stops,proposal.data.changes[0].after.stops);
  const applied=await f.call('routes/iceland/ai/apply',{method:'POST',body:{proposalId:proposal.data.id}});
  assert.equal(applied.status,200);const saved=(await f.call('routes/iceland')).data;
  assert.equal(saved.days[2].t,'南岸慢游');
  assert.deepEqual(saved.days.map(d=>d.s),before.days.map(d=>d.s));
});
test('hotel locks, operation schema, unknown identities and unverified locations are enforced by the server',async()=>{
  const f=await fixture(),base=(await f.call('routes/iceland')).data;const hotel=base.days.flatMap(d=>d.s).find(s=>s.bed),stop=base.days[2].s.find(s=>!s.bed);
  for(const operations of [[{type:'remove',id:hotel.id}],[{type:'update',id:stop.id,fields:{ll:[64,21]}}],[{type:'remove',id:'stop-fiction'}],[{type:'update-day',day:999,fields:{t:'hi'}}]]){
    f.setReply({summary:'test',warnings:[],operations});assert.equal((await f.propose()).status,422);
  }
  f.setReply({summary:'new stop',warnings:[],operations:[{type:'add',day:2,stop:{n:'New waterfall',x:'请核实位置',category:'other'}}]});
  const p=await f.propose();assert.equal(p.status,200);const next=p.data.changes[0].after.stops.at(-1);assert.equal(next.ll,null);assert.equal(next.drive,null);
  f.setReply({summary:'请问具体哪天？',warnings:[],operations:[]});const empty=await f.propose();assert.equal(empty.data.changes.length,0);assert.equal((await f.call('routes/iceland/ai/apply',{method:'POST',body:{proposalId:empty.data.id}})).status,400);
});
test('stale, expired and credential-rotated proposals cannot overwrite current itinerary',async()=>{
  const f=await fixture(),p=await f.propose();const input={proposalId:p.data.id};
  f.tick(30*60000);assert.equal((await f.call('routes/iceland/ai/apply',{method:'POST',body:input})).status,410);
  const p2=await f.propose();const before=(await f.call('routes/iceland')).data;
  await f.call('routes/iceland',{method:'PUT',body:{days:before.days,baseRevision:0,operationId:'manual-save-0001'}});
  assert.equal((await f.call('routes/iceland/ai/apply',{method:'POST',body:{proposalId:p2.data.id}})).status,409);
  assert.equal((await f.propose()).status,409);
  const user=f.data.get('users/'+digest('owner'));user.authVersion='new-auth';f.data.get('sessions/'+digest('owner'.padEnd(43,'x'))).authVersion='new-auth';
  assert.equal((await f.call('routes/iceland/ai/apply',{method:'POST',body:{proposalId:p2.data.id}})).status,404);
});
test('concurrent calls obey atomic daily caps, deduplicate network retries and reset by Shanghai date',async()=>{
  const f=await fixture({dailyLimit:2,globalLimit:2});
  const result=await Promise.all([f.propose(),f.propose(),f.propose()]);assert.deepEqual(result.map(r=>r.status).sort(),[200,200,429]);assert.equal(f.calls,2);
  f.tick(24*3600000); // issue a renewed session for the next day
  for(const value of f.data.values())if(value.expiresAt)value.expiresAt+=86400000;
  const p=await f.propose({operationId:'same-request-001'});const again=await f.propose({operationId:'same-request-001'});assert.equal(again.data.id,p.data.id);assert.equal(f.calls,3);
  assert.equal((await f.propose({operationId:'same-request-001',instruction:'different'})).status,409);
});
test('failure metering records validation failures and timeouts without returning provider secrets; missing usage stays unknown',async()=>{
  const f=await fixture();f.setFetch(()=>Response.json({choices:[{finish_reason:'length',message:{content:'{"partial":'}}],usage:{prompt_tokens:12,completion_tokens:4}}));
  assert.equal((await f.propose()).status,422);
  let u=(await f.call('admin/ai-usage')).data;assert.equal(u.totals.failed,1);assert.equal(u.totals.total,16);assert.equal(u.records[0].usage.estimatedUsd,null);
  f.setFetch(()=>{throw new DOMException('secret detail','TimeoutError');});const result=await f.propose();assert.equal(result.status,502);assert.doesNotMatch(JSON.stringify(result),/secret/);
  f.setFetch(()=>Response.json({error:{message:'secret-key-here'}},{status:401}));assert.doesNotMatch(JSON.stringify(await f.propose()),/secret-key/);
  u=(await f.call('admin/ai-usage')).data;assert.equal(u.totals.calls,3);assert.equal(u.totals.usageMissing,2);assert.equal(u.totals.costMissing,3);
  assert.equal(meterUsage(null,{input:null,cached:null,output:null}).total,null);
});
test('failed storage reservations cannot call the provider, and unknown completion is not reported as success',async()=>{
  const f=await fixture();const original=f.store.setJSON;
  f.store.setJSON=async(k,...rest)=>{if(k.includes('/claims/'))throw new Error('storage down');return original(k,...rest);};
  assert.equal((await f.propose()).status,503);assert.equal(f.calls,0);
  f.store.setJSON=original;
  f.setFetch(()=>{throw new DOMException('timeout','TimeoutError');});await f.propose();
  const key=[...f.data.keys()].find(k=>k.includes('/requests/')&&f.data.get(k).status==='failed');const entry=f.data.get(key);entry.status='pending';f.tick(61000);
  assert.equal((await f.call('admin/ai-usage')).data.records[0].status,'unknown');
});
test('budget reservations fail closed without prices and stay bounded across concurrent administrators',async()=>{
  const off=await fixture({budgetUsd:1,rates:{input:null,cached:null,output:null}});assert.equal((await off.propose()).status,503);assert.equal(off.calls,0);
  const f=await fixture({budgetUsd:0.1,dailyLimit:10,globalLimit:10}); // only one maximum-size request fits
  const second=f.call('routes/iceland/ai/propose',{user:'admin2',method:'POST',body:{instruction:'later',baseRevision:0,lockStays:true,operationId:'admin2-budget-request'}});
  const result=await Promise.all([f.propose(),second]);assert.deepEqual(result.map(r=>r.status).sort(),[200,429]);assert.equal(f.calls,1);
  const usage=(await f.call('admin/ai-usage')).data;assert.ok(usage.reservedUsd<=0.1);assert.equal(usage.totals.calls,1);
});
test('quota/storage reads paginate and same-request contenders produce at most one model call',async()=>{
  const f=await fixture();const original=f.store.list;
  f.store.list=async({prefix,cursor})=>{const all=(await original({prefix})).blobs;const offset=Number(cursor||0);return {blobs:all.slice(offset,offset+1),...(all.length>offset+1?{cursor:String(offset+1)}:{})};};
  const result=await Promise.all([f.propose({operationId:'shared-operation-1'}),f.propose({operationId:'shared-operation-1'})]);
  assert.ok(result.some(r=>r.status===200));assert.equal(f.calls,1);await f.propose();
  const usage=(await f.call('admin/ai-usage')).data;assert.equal(usage.totals.calls,2);assert.equal(usage.records.length,2);
});
const file=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,15));
test('cloud adapter forwards EdgeOne context variables to AI configuration without returning the key',async()=>{
  const source=(await file('cloud-functions/api/cloud/[[path]].js')).replace(/^import .*;\n/gm,'').replace('export default ','');
  let captured;
  const handler=new Function('getStore','makeApi','adminNames','aiConfig',source+'\nreturn onRequest;')(
    name=>({name}),(_store,options)=>{captured=options;return async()=>Response.json({ok:true});},['owner'],aiConfig);
  const response=await handler({request:new Request('https://preview.test/api/cloud/health'),env:{TRAVEL_AI_KEY:'fake-context-key',TRAVEL_AI_MODEL:'context-model',TRAVEL_AI_DAILY_LIMIT:'2'}});
  assert.equal(captured.aiOptions.config.key,'fake-context-key');assert.equal(captured.aiOptions.config.model,'context-model');assert.equal(captured.aiOptions.config.dailyLimit,2);assert.doesNotMatch(await response.text(),/fake-context-key/);
});
test('AI UI escapes generated text, never auto-applies, clears invalidated proposals and ignores account-switch races',async()=>{
  const dom=new JSDOM(await file('dist/iceland/index.html'),{url:'https://preview.test/iceland/',runScripts:'outside-only'}),w=dom.window;
  try{
    for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
    const state={revision:0,days:w.TRIP.days,canEdit:true};w.TravelRoutes={load:async()=>state};w.AbortSignal=AbortSignal;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
    let applies=0,release=null;w.fetch=async(url,opts)=>{
      if(url.endsWith('/me'))return Response.json({user:{id:'owner'}});
      if(url.endsWith('/status'))return Response.json({config:{available:true}});
      if(url.endsWith('/apply')){applies++;return Response.json({revision:1});}
      if(release==='wait')return new Promise(r=>{release=r;});
      return Response.json({id:'abc',summary:'<img src=x onerror=alert(1)>',warnings:['<script>bad</script>'],changes:[{day:0,date:'10/2',before:{title:'old',stops:[]},after:{title:'new',stops:[]}}]});
    };
    w.eval(await file('assets/travel-ai.js'));const $=id=>w.document.getElementById(id);
    $('ai-open').click();await tick();$('ai-instruction').value='change';$('ai-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
    assert.equal(applies,0);assert.equal($('ai-results').querySelector('img,script'),null);assert.equal($('ai-apply').hidden,false);
    $('ai-instruction').dispatchEvent(new w.Event('input'));assert.equal($('ai-apply').hidden,true);
    release='wait';$('ai-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();w.dispatchEvent(new w.Event('travel-account-switched'));
    release(Response.json({id:'late',summary:'late',warnings:[],changes:[]}));await tick();assert.equal($('ai-dialog').open,false);assert.equal($('ai-results').textContent,'');
  }finally{w.close();}
});
test('admin AI dashboard distinguishes unknown usage, renders hostile metadata as text and clears on logout',async()=>{
  const dom=new JSDOM(await file('dist/admin/index.html'),{url:'https://preview.test/admin/',runScripts:'outside-only'}),w=dom.window;
  try{
    w.AbortSignal=AbortSignal;w.fetch=async()=>Response.json({date:'2026-09-30',config:{...aiConfig({}),key:undefined,configured:false,available:false},totals:{calls:1,success:0,failed:1,total:0,input:0,output:0,costMissing:1,usageMissing:1,pending:0,unknown:0},accounts:{'<img src=x>':1},reservedUsd:null,records:[{actor:'<script>bad</script>',trip:'iceland',model:'demo',status:'failed',startedAt:Date.now(),error:'timeout',usage:null}]});
    w.eval(await file('assets/admin-ai.js'));const $=id=>w.document.getElementById(id);
    w.dispatchEvent(new w.CustomEvent('travel-account-state',{detail:{id:'owner',role:'admin'}}));$('ad-tab-ai').click();await tick();
    assert.match($('ad-ai-stats').textContent,/未知/);assert.equal($('ad-ai-records').querySelector('script,img'),null);assert.match($('ad-ai-records').textContent,/模型超时/);
    w.dispatchEvent(new w.Event('travel-account-switched'));assert.equal($('ad-ai-records').textContent,'');assert.equal($('ad-ai-config').textContent,'');
  }finally{w.close();}
});

test('a shared route proposal may finish while reading the map and opens again without a second generation',async()=>{
 const dom=new JSDOM(await file('dist/iceland/index.html'),{url:'https://preview.test/iceland/',runScripts:'outside-only'});
 const w=dom.window;
 try{
  for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
  w.TravelRoutes={load:async()=>({revision:2,canEdit:true})};w.AbortSignal=AbortSignal;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let finish,calls=0,applies=0;
  w.fetch=async url=>{
   if(url.endsWith('/me'))return Response.json({user:{id:'u',role:'admin'}});
   if(url.endsWith('/status'))return Response.json({config:{available:true}});
   if(url.endsWith('/apply'))applies++;
   if(url.endsWith('/propose')){calls++;return new Promise(resolve=>finish=resolve);}
   throw Error('unexpected '+url);
  };
  w.eval(await file('assets/travel-ai.js'));
  const $=id=>w.document.getElementById(id);
  $('ai-open').click();await tick();
  $('ai-instruction').value='把下午留给博物馆';$('ai-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  await tick();$('ai-close').click();assert.equal($('ai-dialog').open,false);
  finish(Response.json({id:'suggestion',warnings:[],summary:'下午去博物馆',changes:[]}));await tick();
  assert.match($('ai-open').textContent,/查看 AI 建议/);$('ai-open').click();await tick();
  assert.equal($('ai-instruction').value,'把下午留给博物馆');assert.match($('ai-results').textContent,/下午去博物馆/);
  assert.equal(calls,1);assert.equal(applies,0);
 }finally{w.close();}
});
