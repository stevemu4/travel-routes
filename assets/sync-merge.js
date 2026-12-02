const clone=value=>JSON.parse(JSON.stringify(value));
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));return value;}
function substantive(record){if(!record)return null;const value=clone(record);delete value.updatedAt;if(value.snapshot){for(const key of ['screen','createStep','activeDay','todayMode'])delete value.snapshot[key];value.snapshot.dayStates=value.snapshot.dayStates?.filter(([,s])=>s.change!=='original'||s.confirmed);}return canonical(value);}
export const sameRecord=(a,b)=>JSON.stringify(substantive(a))===JSON.stringify(substantive(b));
export function mergeRecords(base,local,remote,newId=()=>crypto.randomUUID()){
  const b=new Map(base.map(r=>[r.id,r]));const l=new Map(local.map(r=>[r.id,r]));const r=new Map(remote.map(r=>[r.id,r]));const records=[];const conflicts=[];
  for(const id of new Set([...b.keys(),...l.keys(),...r.keys()])){
    const before=b.get(id),here=l.get(id),there=r.get(id);
    if(sameRecord(here,there)){if(here)records.push(clone(here));continue;}
    if(sameRecord(here,before)){if(there)records.push(clone(there));continue;}
    if(sameRecord(there,before)){if(here)records.push(clone(here));continue;}
    if(there)records.push(clone(there));
    if(here){const copy={...clone(here),id:newId(),title:(here.title+'（本机冲突副本）').slice(0,100),customTitle:true,updatedAt:new Date().toISOString()};records.push(copy);conflicts.push({original:id,copy:copy.id});}
  }
  if(records.length>100)throw new Error('合并后超过 100 趟旅行，请先导出备份并整理行程');
  return {records,conflicts};
}
