import test from 'node:test';import assert from 'node:assert/strict';import {makeApi} from '../server/sync-api.mjs';
const origin='https://preview.test';
const plan={title:'京都五日慢游',summary:'慢慢走，看看老街',destination:'京都',timezone:'Asia/Tokyo',travelMode:'transit',assumptions:['公共交通','日期待定'],questions:[],days:Array.from({length:5},(_,i)=>({city:'京都',theme:'京都第 '+(i+1)+' 天',stayArea:'四条河原町'}))};
const itinerary={days:plan.days.map((d,i)=>({stops:[{name:'清水寺'+i,query:'清水寺 京都 日本',note:'建议慢慢游览',category:'sight',lat:1,lon:2,booking:'PRIVATE'},{name:'鸭川',query:'鸭川 京都',note:'留一点自由时间',category:'sight'}]}))};
async function fixture(options={}){
 const data=new Map(),calls=[];let responseOverride=null,delay=null;
 const store={get:async k=>structuredClone(data.get(k)||null),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},delete:async k=>data.delete(k)};
 const fetchImpl=async(url,o)=>{const req=JSON.parse(o.body);calls.push({url,req});if(delay)await delay;const task=JSON.parse(req.messages[1].content).task;return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(responseOverride||(task==='outline'?plan:task==='revise-day'?{days:[itinerary.days[0]]}:itinerary))}}],usage:{prompt_tokens:200,completion_tokens:300,prompt_cache_hit_tokens:0}});};
 const config={key:'test-only',model:'test-model',enabled:true,dailyLimit:30,globalLimit:60,timeoutMs:2000,maxTokens:4096,budgetUsd:null,rates:{input:1,cached:1,output:1},...options};
 const api=makeApi(store,{rateLimit:false,aiOptions:{config,fetchImpl}});
 const call=async(path,{cookie='',body,method=body?'POST':'GET',headers={}}={})=>{const r=await api(new Request(origin+'/api/cloud/'+path,{method,headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Travel-Request':'1',...headers},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const owner=(await call('register',{body:{name:'alice_test',password:'password-test'}})).cookie,other=(await call('register',{body:{name:'other_test',password:'password-test'}})).cookie;
 const create=()=>call('journeys',{cookie:owner,body:{prompt:'PRIVATE-NEEDS 京都五日，喜欢咖啡',dayCount:5,operationId:'create-operation-1'}});
 const mutate=(s,action,extra={})=>call('journeys/'+s.id+'/'+action,{cookie:owner,body:{baseRevision:s.revision,operationId:crypto.randomUUID(),...extra}});
 const generated=async()=>{let s=(await create()).data;s=(await mutate(s,'outline')).data;s=(await mutate(s,'generate',{outline:s.outline})).data;return s;};
 return {call,owner,other,create,mutate,generated,data,calls,override:v=>responseOverride=v,delay:p=>delay=p};
}
test('from zero creates private owned drafts and explicit confirmed publication exposes only a snapshot',async()=>{
 const f=await fixture();let s=await f.generated();assert.equal(s.visibility,'private');assert.equal(s.stage,'ready');assert.equal(s.days.length,5);assert.equal(f.calls.length,2);assert.equal(s.days[0].stops[0].place,null);assert.equal(s.days[0].stops[0].lat,undefined);
 for(const path of ['journeys/'+s.id,'journeys/'+s.id+'/outline'])assert.equal((await f.call(path,{cookie:f.other})).status,404);
 assert.equal((await f.call('journeys',{cookie:f.other})).data.journeys.length,0);assert.equal((await f.call('journeys?scope=public',{cookie:f.other})).data.journeys.length,0);
 assert.equal((await f.mutate(s,'publish',{confirm:true})).status,400);s=(await f.mutate(s,'save')).data;assert.equal((await f.mutate(s,'publish')).status,400);
 s=(await f.mutate(s,'publish',{confirm:true})).data;let guest=(await f.call('journeys/'+s.id,{cookie:f.other})).data;assert.equal(guest.owned,false);assert.equal(guest.days.length,5);assert.doesNotMatch(JSON.stringify(guest),/PRIVATE-NEEDS|brief|outline|ownerId|operationId|authVersion|dayProposal/);
 const savedDay=s.days[1];s=(await f.mutate(s,'edit-day',{day:0,theme:'PRIVATE REVISION',stops:s.days[0].stops.map(x=>({...x,note:'new private detail'}))})).data;
 assert.deepEqual(s.days[1],savedDay);assert.equal(s.hasUnpublishedChanges,true);guest=(await f.call('journeys/'+s.id,{cookie:f.other})).data;assert.doesNotMatch(JSON.stringify(guest),/PRIVATE REVISION|new private detail/);
 assert.equal((await f.call('journeys/'+s.id+'/private',{cookie:f.other,body:{baseRevision:s.revision,operationId:crypto.randomUUID()}})).status,404);
 s=(await f.mutate(s,'private')).data;assert.equal((await f.call('journeys/'+s.id,{cookie:f.other})).status,404);assert.equal((await f.call('journeys?scope=public',{cookie:f.other})).data.journeys.length,0);
});
test('authentication, CSRF, conflicts, duplicate creation and hidden ownership are enforced',async()=>{
 const f=await fixture();assert.equal((await f.call('journeys')).status,401);let s=(await f.create()).data;assert.equal((await f.create()).data.id,s.id);
 assert.equal((await f.call('journeys/'+s.id+'/outline',{cookie:f.owner,body:{baseRevision:s.revision,operationId:crypto.randomUUID()},headers:{Origin:'https://evil.test'}})).status,403);
 assert.equal((await f.mutate({...s,revision:0},'outline')).status,409);assert.equal(f.calls.length,0);
 const race=await Promise.all([f.mutate(s,'outline'),f.mutate(s,'outline')]);assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);
});
test('malformed AI output and provider failure retain private requirements and confirmed framework',async()=>{
 const f=await fixture();let s=(await f.create()).data;f.override({...plan,days:[]});assert.equal((await f.mutate(s,'outline')).status,422);s=(await f.call('journeys/'+s.id,{cookie:f.owner})).data;assert.equal(s.stage,'brief');assert.match(s.brief.prompt,/PRIVATE-NEEDS/);
 f.override(null);s=(await f.mutate(s,'outline')).data;f.override({days:[]});assert.equal((await f.mutate(s,'generate',{outline:s.outline})).status,422);s=(await f.call('journeys/'+s.id,{cookie:f.owner})).data;assert.equal(s.stage,'outline');assert.equal(s.outline.days.length,5);
});
test('daily budgets restrict model calls and revoked sessions cannot save a pending AI response',async()=>{
 const limited=await fixture({dailyLimit:1});let s=(await limited.create()).data;s=(await limited.mutate(s,'outline')).data;assert.equal((await limited.mutate(s,'generate',{outline:s.outline})).status,429);assert.equal(limited.calls.length,1);
 const f=await fixture();s=(await f.create()).data;let release;f.delay(new Promise(r=>release=r));const pending=f.mutate(s,'outline');while(!f.calls.length)await new Promise(r=>setTimeout(r,5));await f.call('logout',{cookie:f.owner,body:{}});release();assert.equal((await pending).status,401);
});
test('AI day changes require explicit application and preserve all other days',async()=>{const f=await fixture();let s=await f.generated();const before=s.days;s=(await f.mutate(s,'revise-day',{day:2,instruction:'减少步行'})).data;assert.deepEqual(s.days,before);assert.equal(s.dayProposal.day,2);s=(await f.mutate(s,'apply-day')).data;assert.deepEqual(s.days[0],before[0]);assert.deepEqual(s.days[4],before[4]);assert.equal(s.dayProposal,null);});

test('clarification answers retain the original UK brief and numbered questions across multiple rounds',async()=>{
 const f=await fixture();const prompt='2027年2月去英国，伦敦和爱丁堡，两个人，喜欢博物馆，公共交通，节奏轻松';
 let s=(await f.call('journeys',{cookie:f.owner,body:{prompt,dayCount:7,start:'2027-02-10',operationId:'uk-clarification-test'}})).data;
 const uk={...plan,title:'英国七日旅行',destination:'英国',timezone:'Europe/London',days:Array.from({length:7},(_,i)=>({city:i<4?'伦敦':'爱丁堡',theme:'城市慢游',stayArea:'市中心'}))};
 const questions=['是否接受伦敦进、爱丁堡出？','有没有必须去的景点？','城市之间乘火车可以吗？'];
 f.override({...uk,questions,days:[]});s=(await f.mutate(s,'outline')).data;assert.equal(s.stage,'questions');
 f.override({...uk,questions:['最后一天需要返回伦敦吗？'],days:[]});s=(await f.mutate(s,'outline',{answer:'第二个没有 其他ok'})).data;
 const sent=JSON.parse(f.calls.at(-1).req.messages[1].content);assert.equal(sent.prompt,prompt);assert.equal(sent.dayCount,7);assert.equal(sent.start,'2027-02-10');assert.deepEqual(sent.followUps,[{questions,answer:'第二个没有 其他ok'}]);
 f.override(uk);s=(await f.mutate(s,'outline',{answer:'不用回伦敦'})).data;assert.equal(s.stage,'outline');assert.equal(s.brief.prompt,prompt);assert.equal(s.brief.followUps.length,2);assert.deepEqual(s.brief.followUps[1],{questions:['最后一天需要返回伦敦吗？'],answer:'不用回伦敦'});
 const context=JSON.parse(f.calls.at(-1).req.messages[1].content);assert.equal(context.followUps[0].answer,'第二个没有 其他ok');assert.equal(context.followUps[1].answer,'不用回伦敦');
 assert.equal(s.visibility,'private');assert.equal((await f.call('journeys/'+s.id,{cookie:f.other})).status,404);
});
test('older client prompt fields cannot overwrite a brief; failed replanning retains context and invalidates the old plan',async()=>{
 const f=await fixture();let s=(await f.create()).data;const original=s.brief.prompt;
 f.override({...plan,questions:['是否需要往返同一城市？','是否有必去景点？'],days:[]});s=(await f.mutate(s,'outline')).data;
 f.override(plan);s=(await f.mutate(s,'outline',{prompt:'第二个没有 其他ok'})).data;assert.equal(s.brief.prompt,original);assert.equal(s.brief.followUps[0].answer,'第二个没有 其他ok');
 f.override({days:[]});assert.equal((await f.mutate(s,'outline',{feedback:'改去英国，伦敦和爱丁堡'})).status,422);
 s=(await f.call('journeys/'+s.id,{cookie:f.owner})).data;assert.equal(s.stage,'brief');assert.equal(s.outline,null);assert.deepEqual(s.days,[]);assert.equal(s.brief.prompt,original);assert.equal(s.brief.followUps[1].answer,'改去英国，伦敦和爱丁堡');
 f.override(plan);s=(await f.mutate(s,'outline')).data;assert.equal(s.brief.followUps.length,2);assert.equal(JSON.parse(f.calls.at(-1).req.messages[1].content).followUps.length,2);
});
