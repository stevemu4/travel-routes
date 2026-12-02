import {routeScope} from './route-catalog.mjs';
import {aiConfig} from './travel-ai.mjs';

// Immutable revisions keep concurrent administrator changes from overwriting each other.
export function aiSettings({store,json,body,fail,sessionUser,admins,now,baseConfig=aiConfig()}) {
  const prefix=request=>'travel-ai-settings/v1/'+routeScope(request)+'/';
  async function state(request) {
    const p=prefix(request);let cursor,keys=[];
    do {const page=await store.list({prefix:p,consistency:'strong',...(cursor?{cursor}:{})});keys.push(...page.blobs.map(x=>x.key).filter(k=>/^\d{12}\.json$/.test(k.slice(p.length))));cursor=page.cursor;} while(cursor);
    const last=keys.sort().at(-1);
    return last?await store.get(last,{type:'json',consistency:'strong'}):{revision:0,budgetUsd:baseConfig.budgetUsd};
  }
  async function resolve(request) {return {...baseConfig,budgetUsd:(await state(request)).budgetUsd};}
  async function handle(request) {
    const actor=await sessionUser(request);if(!actor)fail(401,'请先登录');if(!admins.has(actor.user.name))fail(403,'仅管理员可以调整 AI 预算');
    const current=await state(request);
    const view=s=>({revision:s.revision,budgetUsd:s.budgetUsd,updatedAt:s.updatedAt||null});
    if(request.method==='GET')return json(view(current));
    if(request.method!=='PUT')fail(405,'不支持此操作');
    const input=await body(request),value=input.budgetUsd;
    if(value!==null&&(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100||Math.abs(value*100-Math.round(value*100))>1e-7))fail(400,'预算须为 0–100 美元，最多两位小数');
    if(!Number.isInteger(input.baseRevision)||input.baseRevision!==current.revision)fail(409,'预算已在其他页面修改，请刷新后重试');
    const next={revision:current.revision+1,budgetUsd:value,updatedAt:new Date(now()).toISOString(),actorId:actor.user.id};
    try {await store.setJSON(prefix(request)+String(next.revision).padStart(12,'0')+'.json',next,{onlyIfNew:true});}
    catch(e){if(e.code==='PRECONDITION_FAILED')fail(409,'预算已在其他页面修改，请刷新后重试');throw e;}
    return json(view(next));
  }
  return {handle,resolve};
}
