/* Personal reminders: shared calendar-day validation and offline merge rules. */
(function(scope){
 'use strict';
 const blank=()=>({schema:1,items:[]});
 const date=v=>typeof v==='string'&&(v===''||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v));
 const text=(v,n,required=false)=>typeof v==='string'&&v.length<=n&&(!required||v.trim().length>0);
 function validate(value){
  if(!value||value.schema!==1||Object.keys(value).some(k=>!['schema','items'].includes(k))||!Array.isArray(value.items)||value.items.length>500)throw new Error('备忘录数量或格式不正确');
  const ids=new Set();
  for(const x of value.items){
   if(!x||Object.keys(x).some(k=>!['id','title','body','trip','kind','amount','currency','due','done','updatedAt','createdAt','recordedDate','deleted'].includes(k))||!text(x.id,100,true)||!/^[a-zA-Z0-9_-]+$/.test(x.id)||ids.has(x.id)||!text(x.title,120,true)||!text(x.body,4000)||!text(x.trip,80)||!/^([a-z0-9-]+)?$/.test(x.trip)||!['note','deposit'].includes(x.kind)||!text(x.amount,14)||!(x.amount===''||/^\d{1,9}(\.\d{1,2})?$/.test(x.amount))||!['CNY','EUR','ISK','USD','GBP','JPY','HKD'].includes(x.currency)||!date(x.due)||typeof x.done!=='boolean'||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<=0||x.updatedAt>=8640000000000000||(x.deleted!==undefined&&x.deleted!==true))throw new Error('请检查备忘录的内容、金额和日期');
   if(x.createdAt!==undefined&&(!Number.isSafeInteger(x.createdAt)||x.createdAt<=0||x.createdAt>x.updatedAt))throw new Error('记录日期不正确');
   if(x.recordedDate!==undefined&&(!x.recordedDate||!date(x.recordedDate)))throw new Error('记录日期不正确');
   ids.add(x.id);
  }
  if(JSON.stringify(value).length>512*1024)throw new Error('备忘录内容过多，请精简后重试');
  return true;
 }
 const valid=v=>{try{return validate(v);}catch{return false;}};
 // Tombstones remain so a long-offline device cannot resurrect removed items.
 function merge(a,b){const map=new Map();for(const x of [...(a?.items||[]),...(b?.items||[])]){const old=map.get(x.id);if(!old||x.updatedAt>=old.updatedAt)map.set(x.id,x);}return {schema:1,items:[...map.values()].sort((x,y)=>x.id.localeCompare(y.id)).map(x=>({...x}))};}
 const same=(a,b)=>JSON.stringify(merge(a,null))===JSON.stringify(merge(b,null));
 function today(now=new Date()){return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;}
 const recordedDate=x=>x.recordedDate||today(new Date(x.createdAt||x.updatedAt));
 const state=(x,day=today())=>x.done?'done':!x.due?'undated':x.due<day?'overdue':x.due===day?'today':'upcoming';
 const live=v=>(v?.items||[]).filter(x=>!x.deleted);
 const dueCount=v=>live(v).filter(x=>!x.done&&x.due&&x.due<=today()).length;
 const api={blank,validate,valid,merge,same,today,recordedDate,state,live,dueCount};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else scope.TravelMemos=api;
})(typeof globalThis!=='undefined'?globalThis:this);
