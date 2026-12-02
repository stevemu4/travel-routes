import {journeyWeather} from './journey-weather.mjs';
import {placeLookup} from './place-lookup.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {routeScope} from './route-catalog.mjs';
import {journeyModel} from './journey-model.mjs';
const idPattern=/^j-[a-f0-9-]{36}$/;
const digest=x=>createHash('sha256').update(x).digest('hex');
const prefix=req=>`personal-journeys/v1/${routeScope(req)}/`;
const read=(store,k)=>store.get(k,{type:'json',consistency:'strong'});
async function keys(store,p){let cursor,out=[];do{const page=await store.list({prefix:p,consistency:'strong',...(cursor?{cursor}:{})});out.push(...page.blobs.map(b=>b.key));cursor=page.cursor;}while(cursor);return out;}
async function latest(store,req,id){if(!idPattern.test(id))return null;const p=prefix(req)+id+'/',last=(await keys(store,p)).filter(k=>/^\d{12}\.json$/.test(k.slice(p.length))).sort().at(-1);return last?read(store,last):null;}
function text(v,n,fail,required=true){if(typeof v!=='string'||v.length>n||(required&&!v.trim()))fail(400,'请检查填写的内容');return v.trim();}
function outline(v,count,fail){
 if(!v||!Array.isArray(v.days)||!Array.isArray(v.questions)||!Array.isArray(v.assumptions)||v.questions.length>3||v.assumptions.length>8)fail(422,'旅行框架格式不完整，请重新生成');
 const questions=v.questions.map(x=>text(x,300,fail));
 if((!questions.length&&v.days.length!==count)||(questions.length&&v.days.length!==0&&v.days.length!==count))fail(422,'AI 未按旅行天数生成框架，请重试');
 const timezone=text(v.timezone||'UTC',80,fail);try{new Intl.DateTimeFormat('en',{timeZone:timezone});}catch{fail(422,'AI 返回的时区无效');}
 return {title:text(v.title||'新的旅行',100,fail),summary:text(v.summary||'',400,fail,false),destination:text(v.destination||'',120,fail,false),timezone,travelMode:['transit','driving','walking'].includes(v.travelMode)?v.travelMode:'transit',questions,assumptions:v.assumptions.map(x=>text(x,300,fail)),days:v.days.map(d=>({city:text(d.city,100,fail),theme:text(d.theme,160,fail),stayArea:text(d.stayArea||'待选择',120,fail)}))};
}
function itinerary(value,plan,fail){
 if(!Array.isArray(value?.days)||value.days.length!==plan.days.length)fail(422,'每日安排的天数不完整，原草稿未被覆盖');
 return value.days.map((day,i)=>{if(!Array.isArray(day.stops)||day.stops.length<1||day.stops.length>8)fail(422,'地点数量不正确，请重新生成');return {city:plan.days[i].city,theme:plan.days[i].theme,stayArea:plan.days[i].stayArea,stops:day.stops.map(s=>({id:'stop-'+randomUUID(),name:text(s.name,160,fail),city:text(s.city||plan.days[i].city,100,fail),query:text(s.query||s.name+' '+plan.days[i].city,250,fail),note:text(s.note||'',1000,fail,false),category:['sight','food','stay','transport','other'].includes(s.category)?s.category:'other',place:null}))};});
}
function ownerView(s,actor){const own=s.ownerId===actor.id;return {id:s.id,revision:s.revision,owned:own,visibility:s.visibility,stage:own?s.stage:'saved',title:own?(s.outline?.title||'未命名旅行'):s.published.title,outline:own?s.outline:undefined,brief:own?s.brief:undefined,dayProposal:own?s.dayProposal:undefined,days:own?s.days:s.published.days,publicTitle:s.published?.title,summary:own?s.outline?.summary:s.published.summary,destination:own?s.outline?.destination:s.published.destination,timezone:own?s.outline?.timezone:s.published.timezone,travelMode:own?s.outline?.travelMode:s.published.travelMode,dayCount:own?s.brief.dayCount:s.published.days.length,start:own?s.brief.start:s.published.start,updatedAt:s.updatedAt,hasUnpublishedChanges:own&&s.visibility==='public'&&s.contentRevision!==s.published?.contentRevision};}
export async function readPublishedJourneys(store, req, id) {
 const view=s=>ownerView(s,{id:null});
 if(id){const s=await latest(store,req,id);return s?.visibility==='public'&&s.published?view(s):null;}
 const p=prefix(req),ids=[...new Set((await keys(store,p)).map(k=>k.slice(p.length).split('/')[0]).filter(x=>idPattern.test(x)))];
 const states=await Promise.all(ids.map(id=>latest(store,req,id)));
 return {journeys:states.filter(s=>s?.visibility==='public'&&s.published).map(view).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))};
}
export function personalJourneys({store,json,body,fail,sessionUser,now,aiOptions={}}){
 const model=journeyModel({store,fail,now,...aiOptions});
 const places=placeLookup({store,fail,now,fetchImpl:aiOptions.placeFetchImpl});
 async function save(req,previous,next,operationId){const revision=(previous?.revision||0)+1,record={...next,revision,operationId,updatedAt:new Date(now()).toISOString()};try{await store.setJSON(prefix(req)+record.id+'/'+String(revision).padStart(12,'0')+'.json',record,{onlyIfNew:true});}catch(e){if(e.code==='PRECONDITION_FAILED')fail(409,'另一页面更新了草稿，请刷新后继续。');throw e;}return record;}
 return async(req,id,action)=>{
  const current=await sessionUser(req);if(!current)fail(401,'请先登录');const actor=current.user;
  if(id==='status'&&req.method==='GET')return json(model.status());
  if(!id&&req.method==='GET'){
   const allKeys=await keys(store,prefix(req)),ids=[...new Set(allKeys.map(k=>k.slice(prefix(req).length).split('/')[0]).filter(x=>idPattern.test(x)))];
   const states=(await Promise.all(ids.map(x=>latest(store,req,x)))).filter(Boolean),scope=new URL(req.url).searchParams.get('scope');
   return json({journeys:states.filter(s=>scope==='public'?s.visibility==='public':s.ownerId===actor.id).map(s=>ownerView(s,scope==='public'?{id:''}:actor)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))});
  }
  if(!id&&req.method==='POST'){
   const input=await body(req),operationId=text(input.operationId,100,fail);if(!/^[a-zA-Z0-9-]{8,100}$/.test(operationId))fail(400,'请求标识无效');
   const brief={prompt:text(input.prompt,3000,fail),dayCount:input.dayCount,start:input.start||''};
   if(!Number.isInteger(brief.dayCount)||brief.dayCount<1||brief.dayCount>14)fail(400,'支持 1–14 天的旅行');
   if(brief.start&&(!/^20\d{2}-\d{2}-\d{2}$/.test(brief.start)||!Number.isFinite(Date.parse(brief.start))||new Date(brief.start).toISOString().slice(0,10)!==brief.start))fail(400,'出发日期不正确');
   const h=digest(actor.id+':'+operationId),newId='j-'+[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join('-'),existing=await latest(store,req,newId);
   if(existing){if(JSON.stringify(existing.brief)!==JSON.stringify(brief))fail(409,'创建请求已变化');return json(ownerView(existing,actor));}
   const existingIds=[...new Set((await keys(store,prefix(req))).map(k=>k.slice(prefix(req).length).split('/')[0]).filter(x=>idPattern.test(x)))];
   const ownCount=(await Promise.all(existingIds.map(x=>latest(store,req,x)))).filter(x=>x?.ownerId===actor.id).length;if(ownCount>=100)fail(400,'每个账号最多保存 100 条行程或草稿');
   const s=await save(req,null,{id:newId,ownerId:actor.id,brief,outline:null,days:[],stage:'brief',visibility:'private',published:null,contentRevision:0},operationId);return json(ownerView(s,actor));
  }
  let s=await latest(store,req,id);if(!s||(s.ownerId!==actor.id&&s.visibility!=='public'))fail(404,'行程不存在，或你没有查看权限');
  if(req.method==='GET'&&action==='weather'){const view=ownerView(s,actor),dayText=new URL(req.url).searchParams.get('day');if(!/^\d{1,2}$/.test(dayText||''))fail(400,'请选择日期');const day=view.days[Number(dayText)],weatherStop=day?.stops.filter(x=>x.place).at(-1),place=weatherStop?.place;if(!day)fail(404,'日期不存在');if(!place)return json({unavailable:true,reason:'location'});return json({...await journeyWeather({store,now,fetchImpl:aiOptions.weatherFetchImpl},place,view.timezone||'UTC'),location:{city:weatherStop.city||day.city,name:weatherStop.name}});}
  if(req.method==='GET'&&!action)return json(ownerView(s,actor));
  if(s.ownerId!==actor.id)fail(404,'行程不存在，或你没有编辑权限');
  if(req.method!=='POST')fail(405,'不支持此操作');const input=await body(req);
  if(!/^[a-zA-Z0-9-]{8,100}$/.test(input.operationId||''))fail(400,'请求标识无效');
  if(s.operationId===input.operationId)return json(ownerView(s,actor));
  if(input.baseRevision!==s.revision)fail(409,'草稿已更新，请刷新后继续');
  let next={...s};
  if(action==='outline'){
   if(s.stage==='saved')fail(400,'已保存的行程请按天调整');
   // Follow-up answers are context, never a replacement for the original brief.
   const questions=s.stage==='questions'?(s.outline?.questions||[]):[];
   let addition=input.answer??input.feedback;
   if(input.answer!==undefined&&!questions.length)fail(409,'追问已更新，请刷新后再回答');
   // Older pages send `prompt`; preserve their original requirements as well.
   if(addition===undefined&&input.prompt!==undefined){
    const legacy=text(input.prompt,3000,fail);
    if(legacy!==s.brief.prompt)addition=legacy.startsWith(s.brief.prompt+'\n补充要求：')?legacy.slice(s.brief.prompt.length+6):legacy;
   }
   const followUps=[...(s.brief.followUps||[])];
   if(addition!==undefined){
    if(followUps.length>=10)fail(400,'补充次数较多，请整理需求后创建新的行程');
    followUps.push({questions,answer:text(addition,3000,fail)});
   }
   const brief={...s.brief,followUps};
   if(Buffer.byteLength(JSON.stringify(brief))>24000)fail(413,'旅行需求过长，请整理后创建新的行程');
   // Persist the answer first; a failed call must not display the old framework
   // as though it was generated from the updated requirements.
   if(addition!==undefined){s=await save(req,s,{...s,brief,outline:null,days:[],stage:'brief',contentRevision:s.contentRevision+1},'brief-'+input.operationId);next={...s};}
   const result=await model.generate(req,actor,input.operationId,'outline',brief);next.outline=outline(result,brief.dayCount,fail);next.stage=next.outline.questions.length?'questions':'outline';next.days=[];next.contentRevision++;
  }else if(action==='generate'){
   if(!s.outline||s.stage==='saved')fail(400,'请先确认旅行框架');
   const plan=outline({...input.outline,questions:[]},s.brief.dayCount,fail);
   // A confirmed framework is persisted even if generation fails.
   s=await save(req,s,{...s,outline:plan,stage:'outline'},'plan-'+input.operationId);next={...s};
   const result=await model.generate(req,actor,input.operationId,'itinerary',{brief:s.brief,outline:plan});next.days=itinerary(result,plan,fail);next.stage='ready';next.contentRevision++;
  }else if(action==='edit-day'){
   if(!s.days.length||!Number.isInteger(input.day)||!s.days[input.day])fail(400,'请选择有效日期');
   const plan={days:[{...s.outline.days[input.day],theme:text(input.theme,160,fail)}]};
   const day=itinerary({days:[{stops:input.stops}]},plan,fail)[0];
   // Preserve independent verified places ONLY for unchanged place queries.
   day.stops.forEach((stop,i)=>{const old=s.days[input.day].stops[i];if(old?.name===stop.name&&old.query===stop.query&&(old.city||s.days[input.day].city)===stop.city)stop.place=old.place;});
   next.days=s.days.map((d,i)=>i===input.day?day:d);next.contentRevision++;
  }else if(action==='revise-day'){
   if(!s.days.length||!Number.isInteger(input.day)||!s.days[input.day])fail(400,'请选择有效日期');
   const instruction=text(input.instruction,1000,fail),plan={days:[s.outline.days[input.day]]};
   const result=await model.generate(req,actor,input.operationId,'revise-day',{instruction,day:s.days[input.day],outline:plan});
   const revised=itinerary(result,plan,fail)[0];
   // Store a proposal; explicit apply is required, preserving all other days.
   next.dayProposal={day:input.day,value:revised,contentRevision:s.contentRevision};
  }else if(action==='apply-day'){
   if(!s.dayProposal||s.dayProposal.contentRevision!==s.contentRevision)fail(409,'建议已过期，请重新生成');next.days=s.days.map((d,i)=>i===s.dayProposal.day?s.dayProposal.value:d);next.dayProposal=null;next.contentRevision++;
  }else if(action==='locate'||action==='place'||action==='enrich'){
   const day=s.days[input.day],stop=day?.stops.find(x=>x.id===input.stopId);if(!stop)fail(404,'找不到地点');
   const context={name:stop.name,query:stop.query,city:stop.city||day.city,destination:s.outline.destination};
   if(action==='locate')return json({items:await places.lookup(context),query:stop.query});
   if(action==='enrich'&&stop.place)return json(ownerView(s,actor));
   const result=action==='enrich'?await places.resolve(context):{place:await places.select(context,input.placeId),status:'matched'};
   next.days=structuredClone(s.days);const target=next.days[input.day].stops.find(x=>x.id===stop.id);target.place=result.place;target.locationStatus=result.status;next.contentRevision++;
  }else if(action==='save'){
   if(s.stage!=='ready'||!s.days.length)fail(400,'请先生成每日安排');next.stage='saved';
  }else if(action==='publish'){
   if(s.stage!=='saved'||input.confirm!==true)fail(400,'请先保存，再确认发布');
   next.visibility='public';next.published={title:s.outline.title,summary:s.outline.summary,start:s.brief.start,destination:s.outline.destination,timezone:s.outline.timezone,travelMode:s.outline.travelMode,days:s.days,contentRevision:s.contentRevision};
  }else if(action==='private'){next.visibility='private';next.published=null;
  }else fail(404,'找不到此操作');
  // A revoked or switched account must not complete a pending AI write.
  const fresh=await sessionUser(req);if(!fresh||fresh.user.id!==actor.id||fresh.user.authVersion!==actor.authVersion)fail(401,'登录已失效，结果未保存');
  return json(ownerView(await save(req,s,next,input.operationId),actor));
 };
}
