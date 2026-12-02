import {randomUUID} from 'node:crypto';
import {trips} from './trips.mjs';
import {publicRoute} from './public-routes.mjs';

export function routeScope(request){
  const host=request.headers.get('eo-pages-host')||new URL(request.url).hostname;
  return host==='travel.auspex-ai.cn'?'production':'preview';
}
const prefixFor=request=>`route-catalog/v1/${routeScope(request)}/`;
export async function catalogState(store,request){
  const prefix=prefixFor(request),keys=[];let cursor;
  do{const page=await store.list({prefix,consistency:'strong',...(cursor?{cursor}:{})});keys.push(...page.blobs.map(b=>b.key).filter(k=>/^\d{12}\.json$/.test(k.slice(prefix.length))));cursor=page.cursor;}while(cursor);
  const key=keys.sort().at(-1),saved=key?await store.get(key,{type:'json',consistency:'strong'}):null;
  if(key&&!saved)throw new Error('旅程列表暂时无法读取');
  return saved||{revision:0,custom:[],archived:[]};
}
// Legacy routes without ownership metadata retain their current public visibility.
// A site administrator manages legacy routes; new routes also retain their creator.
export function routePermission(state,slug,user,admins=new Set()){
 const exists=Object.hasOwn(trips,slug||'')||state.custom.some(t=>t.slug===slug);
 const access=state.access?.[slug]||{},canManage=!!user&&(admins.has(user.name)||access.ownerId===user.id);
 const visibility=access.visibility==='private'?'private':'public';
 return {exists,visibility,canManage,canRead:exists&&!!user&&(visibility==='public'||canManage)};
}
function newRoute(input,fail){
  const text=(value,max,required=false)=>{if(typeof value!=='string'||value.length>max||(required&&!value.trim()))fail(400,'请检查旅程名称和介绍');return value.trim();};
  const title=text(input.title,100,true),summary=text(input.summary||'',300);
  const date=value=>{if(typeof value!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(value))fail(400,'请选择出发和结束日期');const n=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==value)fail(400,'日期不正确');return n;};
  const start=date(input.start),end=date(input.end),count=(end-start)/86400000+1;
  if(count<1||count>60||input.start.slice(0,4)!==input.end.slice(0,4))fail(400,'请选择同一年内连续的 1–60 天');
  const timezone=text(input.timezone,80,true);try{new Intl.DateTimeFormat('en',{timeZone:timezone});}catch{fail(400,'请选择有效的当地时区');}
  if(!['driving','transit','walking'].includes(input.travelMode))fail(400,'请选择交通方式');
  const slug='trip-'+randomUUID(),days=Array.from({length:count},(_,i)=>{const d=new Date(start+i*86400000);return {d:`${d.getUTCMonth()+1}/${d.getUTCDate()}`,t:`第 ${i+1} 天`,c:'#9b654b',km:'待安排',start:'09:00',s:[]};});
  return {slug,dynamic:true,title,shortTitle:title,pageTitle:title,summary,description:summary,year:Number(input.start.slice(0,4)),dateRange:`${input.start.replaceAll('-','/')} – ${input.end.replaceAll('-','/')}`,daysLabel:`${count} 天`,routeLine:'',totalDistance:'',timezone,timezoneLabel:'当地时间',travelMode:input.travelMode,theme:'warm',socialImage:'/assets/favicon.png',destination:{label:title,english:'NEW JOURNEY',categories:[{id:'sight',label:'景点'},{id:'food',label:'餐饮'},{id:'stay',label:'住宿'},{id:'transport',label:'交通'},{id:'other',label:'其他'}]},days};
}
export function routeCatalog({store,json,body,fail,sessionUser,admins,now,routeState}){
  return async request=>{
    const current=await sessionUser(request);if(!current)fail(401,'请先登录');const canEdit=admins.has(current.user.name);
    
    const state=await catalogState(store,request);
    const output=async s=>{
      const definitions=[...Object.keys(trips).map(publicRoute),...s.custom];
      // The catalogue and itinerary share the latest saved day arrangements.
      const scope=new URL(request.url).searchParams.get('scope');
      const routes=await Promise.all(definitions.filter(route=>{const p=routePermission(s,route.slug,current.user,admins);return p.canRead&&(scope!=='public'||p.visibility==='public')&&(scope!=='managed'||p.canManage);}).map(async route=>{const saved=await routeState(store,request,route.slug);const p=routePermission(s,route.slug,current.user,admins);return {...route,days:saved?.days||route.days,archived:s.archived.includes(route.slug),visibility:p.visibility,canManage:p.canManage};}));
      return {revision:s.revision,canEdit,routes};
    };
    if(request.method==='GET')return json(await output(state));
    if(request.method!=='POST')fail(405,'不支持此操作');
    const input=await body(request);
    if(!input||!Number.isSafeInteger(input.baseRevision)||!/^[a-zA-Z0-9-]{8,100}$/.test(input.operationId||''))fail(400,'保存信息不完整');
    if(state.operationId===input.operationId&&state.actor===current.user.id)return json({...await output(state),createdSlug:state.createdSlug});
    if(input.baseRevision!==state.revision)fail(409,'旅程列表已更新，请载入最新列表后再试。');
    const next={revision:state.revision+1,custom:[...state.custom],access:{...state.access},archived:[...state.archived],updatedAt:new Date(now()).toISOString(),operationId:input.operationId,actor:current.user.id};
    if(input.action!=='visibility'&&!canEdit)fail(403,'请使用管理账号登录后编辑旅程');
    if(input.action==='create'){
      if(next.custom.length>=100)fail(400,'最多支持 100 趟自建旅程');
      const route=newRoute(input.trip||{},fail);next.custom.push(route);next.createdSlug=route.slug;next.access[route.slug]={ownerId:current.user.id,visibility:'private'};
    }else if(input.action==='visibility'){
      const permission=routePermission(state,input.slug,current.user,admins);
      if(!permission.exists)fail(404,'找不到这趟旅行');
      if(!permission.canManage)fail(403,'只有创建者或管理者可以设置可见性');
      if(!['public','private'].includes(input.visibility))fail(400,'请选择公开或私人');
      if(input.confirm!==true)fail(400,'请确认可见性变更');
      next.access[input.slug]={...next.access[input.slug],visibility:input.visibility};
    }else if(['archive','restore'].includes(input.action)){
      if(!Object.hasOwn(trips,input.slug||'')&&!next.custom.some(t=>t.slug===input.slug))fail(404,'找不到这趟旅行');
      next.archived=next.archived.filter(s=>s!==input.slug);if(input.action==='archive')next.archived.push(input.slug);
    }else fail(400,'不支持此操作');
    try{await store.setJSON(prefixFor(request)+String(next.revision).padStart(12,'0')+'.json',next,{onlyIfNew:true});}
    catch(e){if(e.code==='PRECONDITION_FAILED')fail(409,'另一台设备刚保存了旅程，请载入最新列表后再试。');throw e;}
    return json({...await output(next),createdSlug:next.createdSlug});
  };
}
