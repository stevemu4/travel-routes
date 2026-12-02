import {sessionUser as readRouteSession} from './auth-session.mjs';
import {adminNames as routeAdmins} from './admin-config.mjs';
import {randomUUID} from 'node:crypto';
import {publicRoute} from './public-routes.mjs';
import {catalogState,routeScope,routePermission} from './route-catalog.mjs';
export {publicRoute,routeScope};
const prefixFor=(request,slug)=>`route-edits/v1/${routeScope(request)}/${slug}/`;
export async function routeState(store,request,slug,revision){
  const route=publicRoute(slug)||(await catalogState(store,request)).custom.find(t=>t.slug===slug);if(!route)return null;
  const prefix=prefixFor(request,slug);
  let keys=[];
  if(revision===undefined){
    let cursor;do{const page=await store.list({prefix,consistency:'strong',...(cursor?{cursor}:{})});keys.push(...page.blobs.map(b=>b.key).filter(k=>/^\d{12}\.json$/.test(k.slice(prefix.length))));cursor=page.cursor;}while(cursor);
    keys.sort();
  }
  const key=revision===undefined?keys.at(-1):revision>0?prefix+String(revision).padStart(12,'0')+'.json':null;
  const saved=key?await store.get(key,{type:'json',consistency:'strong'}):null;
  if(key&&!saved)throw new Error('行程版本暂时无法读取');
  return {revision:saved?.revision||0,days:saved?.days||route.days,updatedAt:saved?.updatedAt||null,operationId:saved?.operationId,actor:saved?.actor,keys,route};
}
export async function editedStop(store,request){
  const q=new URL(request.url).searchParams,slug=q.get('trip'),di=q.get('day'),si=q.get('stop');
  if(!/^\d{1,2}$/.test(di||'')||!/^\d{1,2}$/.test(si||''))return {status:400};
  const state=await routeState(store,request,slug),day=state?.days[Number(di)],stop=day?.s[Number(si)];
  if(!stop?.ll)return {status:404};
  if(q.has('revision')&&q.get('revision')!==String(state.revision))return {status:409};
  return {trip:state.route,day,stop};
}
export function normalizeDays(input,current,route,fail){
  const bad=message=>fail(400,message),text=(v,max,required=false)=>{if(typeof v!=='string'||v.length>max||(required&&!v.trim()))bad('请检查名称、地址和备注的长度');return v.trim();};
  if(!Array.isArray(input)||input.length!==route.days.length)bad('本次只能编辑已有日期中的安排');
  const ids=new Set(),old=new Map(current.flatMap(d=>d.s).map(s=>[s.id,s]));
  return input.map((d,i)=>{
    if(!d||!Array.isArray(d.s)||(!d.s.length&&!route.dynamic)||d.s.length>60)bad('请检查每天的地点数量（最多 60 个）');
    if(d.start!==undefined&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.start))bad('出发时间格式不正确');
    const title=text(d.t,120,true),source=route.days[i];
    const stops=d.s.map((s,j)=>{
      if(!s||!/^stop-[a-z0-9-]{1,80}$/.test(s.id||'')||ids.has(s.id))bad('地点标识无效或重复');ids.add(s.id);
      const previous=old.get(s.id),n=text(s.n,160,true),x=text(s.x??'',2000),address=text(s.address??'',300),mapUrl=text(s.mapUrl??'',1500);
      if(mapUrl){let url;try{url=new URL(mapUrl);}catch{bad('地图链接需要完整的 https 地址');}if(url.protocol!=='https:'||url.username||url.password)bad('地图链接需要完整的 https 地址');}
      if(s.ll!==null&&s.ll!==undefined&&(!Array.isArray(s.ll)||s.ll.length!==2||!s.ll.every(Number.isFinite)||Math.abs(s.ll[0])>90||Math.abs(s.ll[1])>180))bad('地图坐标不正确');
      const changed=!previous||n!==previous.n||address!==(previous.address||'')||mapUrl!==(previous.mapUrl||'')||JSON.stringify(s.ll??null)!==JSON.stringify(previous.ll??null);
      let ll=s.ll??null;
      if(changed&&previous&&JSON.stringify(ll)===JSON.stringify(previous.ll)&&mapUrl===(previous.mapUrl||''))ll=null;
      const result={id:changed&&previous?'stop-'+randomUUID():s.id,n,x,ll,...(address?{address}:{}),...(mapUrl?{mapUrl}:{}),...(s.bed===true?{bed:true}:{}),category:route.destination.categories.some(c=>c.id===s.category)?s.category:'other'};
      if(!changed&&previous)for(const k of ['placeId','placeName','image','imageAlt','credit','source'])if(previous[k])result[k]=previous[k];
      for(const k of ['stay','drive']){if(s[k]!==null&&s[k]!==undefined&&(!Number.isInteger(s[k])||s[k]<0||s[k]>1440))bad('时间请填写 0–1440 分钟');if(Number.isInteger(s[k]))result[k]=s[k];}
      if(s.pri==='opt')result.pri='opt';
      if(s.close){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.close))bad('关门时间格式不正确');result.close=s.close;}
      const prior=current[i].s[j-1],before=d.s[j-1];
      const predecessorChanged=j>0&&(prior?.id!==before?.id||prior?.n!==before?.n||JSON.stringify(prior?.ll)!==JSON.stringify(before?.ll)||(prior?.address||'')!==(before?.address||'')||(prior?.mapUrl||'')!==(before?.mapUrl||''));
      if((changed||predecessorChanged||current[i].s[j]?.id!==s.id)&&s.driveConfirmed!==true)delete result.drive;
      if(j===0)result.drive=0;
      // A title/time-only edit must preserve the original route metadata,
      // including an arrival drive on the day's first stop.
      if(!predecessorChanged&&current[i].s[j]?.id===s.id&&JSON.stringify(s)===JSON.stringify(previous))return structuredClone(previous);
      return result;
    });
    const changed=JSON.stringify(stops.map(s=>[s.id,s.n,s.ll,s.address]))!==JSON.stringify(current[i].s.map(s=>[s.id,s.n,s.ll,s.address]));
    return {d:source.d,t:title,c:source.c,km:changed?'路程待确认':current[i].km,...(d.start?{start:d.start}:{}),s:stops};
  });
}
export function routeEdits({store,json,body,fail,sessionUser,admins,now}){
  return async(request,slug,action)=>{
    const current=await sessionUser(request);if(!current)fail(401,'请先登录');
    const permission=routePermission(await catalogState(store,request),slug,current.user,admins);
    if(!permission.canRead)fail(404,'找不到这趟旅行或没有访问权限');
    if(request.method==='GET'&&action==='access')return json({allowed:true,visibility:permission.visibility,canManage:permission.canManage});
    const state=await routeState(store,request,slug);if(!state)fail(404,'找不到这趟旅行');
    const canEdit=permission.canManage;
    if((request.method!=='GET'||action)&&!canEdit)fail(current?403:401,'请使用管理账号登录后编辑行程');
    const output=s=>({revision:s.revision,route:state.route,days:s.days,updatedAt:s.updatedAt,canEdit,visibility:permission.visibility});
    if(request.method==='GET'&&!action)return json(output(state));
    if(request.method==='GET'&&action==='history'){
      const versions=await Promise.all(state.keys.slice(-20).reverse().map(key=>store.get(key,{type:'json',consistency:'strong'})));
      return json({versions:versions.filter(Boolean).map(v=>({revision:v.revision,updatedAt:v.updatedAt,days:v.days})),baseline:{revision:0,days:state.route.days}});
    }
    if(!['PUT','POST'].includes(request.method)||action)fail(405,'不支持此操作');
    const input=await body(request);
    if(!input||!Number.isSafeInteger(input.baseRevision)||typeof input.operationId!=='string'||!/^[a-zA-Z0-9-]{8,100}$/.test(input.operationId))fail(400,'保存信息不完整');
    if(state.operationId===input.operationId&&state.actor===current.user.id)return json(output(state));
    if(input.baseRevision!==state.revision)fail(409,'行程已在其他设备更新，请先重新载入；你的草稿仍保留。');
    let days;
    if(request.method==='POST'){
      if(!Number.isSafeInteger(input.restoreRevision)||input.restoreRevision<0||input.restoreRevision>=state.revision)fail(400,'请选择更早的版本');
      days=(await routeState(store,request,slug,input.restoreRevision)).days;
    }else days=normalizeDays(input.days,state.days,state.route,fail);
    const next={revision:state.revision+1,days,updatedAt:new Date(now()).toISOString(),operationId:input.operationId,actor:current.user.id};
    try{await store.setJSON(prefixFor(request,slug)+String(next.revision).padStart(12,'0')+'.json',next,{onlyIfNew:true});}
    catch(e){if(e.code==='PRECONDITION_FAILED')fail(409,'另一台设备刚保存了行程，请重新载入后再试。');throw e;}
    return json(output(next));
  };
}

export async function authorizedEditedStop(store,request){
 const current=await readRouteSession(store,request);if(!current)return {status:404};
 const slug=new URL(request.url).searchParams.get('trip');
 const access=routePermission(await catalogState(store,request),slug,current.user,new Set(routeAdmins));
 if(!access.canRead)return {status:404};
 return editedStop(store,request);
}
