import core from '../assets/memos-core.js';
export function personalMemos({store,read,list,body,json,fail,now}){
 async function latest(userId){
  const prefix='personal-memos/'+userId+'/';
  const {blobs}=await list(prefix);const keys=blobs.map(b=>b.key).filter(k=>/^\d{12}\.json$/.test(k.slice(prefix.length))).sort();
  if(!keys.length)return {revision:0,memos:core.blank(),keys:[]};
  const value=await read(keys.at(-1));if(!value)fail(503,'备忘录暂时无法同步');return {...value,keys};
 }
 const visible=s=>({revision:s.revision,memos:s.memos});
 return async(request,user)=>{
  const current=await latest(user.id);
  const response=s=>({accountId:user.id,...visible(s)});
  if(request.method==='GET')return json(response(current));
  if(request.method!=='PUT')fail(405,'Method not allowed');
  const input=await body(request);
  if(!input||!Number.isSafeInteger(input.baseRevision)||input.baseRevision<0||!core.valid(input.memos)||typeof input.operationId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(input.operationId))fail(400,'备忘录格式不正确');
  if(input.accountId!==user.id)fail(403,'账号已切换，请重新加载备忘录');
  if(current.operationId===input.operationId)return json(response(current));
  if(input.baseRevision!==current.revision)return json({error:'另一台设备已更新，请合并后重试',...response(current)},409);
  const next={revision:current.revision+1,memos:input.memos,operationId:input.operationId,at:now()};
  try{await store.setJSON('personal-memos/'+user.id+'/'+String(next.revision).padStart(12,'0')+'.json',next,{onlyIfNew:true});}
  catch(e){if(e.code!=='PRECONDITION_FAILED')throw e;return json({error:'另一台设备已更新，请合并后重试',...response(await latest(user.id))},409);}
  await Promise.allSettled(current.keys.slice(0,Math.max(0,current.keys.length-19)).map(k=>store.delete(k)));
  return json(response(next));
 };
}
