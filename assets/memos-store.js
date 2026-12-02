/* Account-scoped personal memos. Guest notes are imported only on an explicit click. */
(() => {
 const core=window.TravelMemos;if(!core||document.body.hasAttribute('data-expenses-demo'))return;
 const copy=v=>JSON.parse(JSON.stringify(v));
 let identity=null,memos=core.blank(),syncState='loading',status='正在读取…',generation=0,running=null,timer,blocked=false;
 const who=()=>identity?.id||'guest',key=(id=who())=>'travel-memos:v1:'+id;
 const newId=()=>crypto.randomUUID();
 function read(id=who()){
  const raw=localStorage.getItem(key(id));if(!raw)return core.blank();
  const value=JSON.parse(raw);core.validate(value);return value;
 }
 function announce(){window.dispatchEvent(new CustomEvent('travel-memos-change'));}
 function message(text,state){syncState=state;status=text;announce();}
 function save(value){core.validate(value);try{localStorage.setItem(key(),JSON.stringify(value));}catch{throw new Error('此设备存储空间不足，未保存。请保留输入后重试');}memos=value;announce();}
 function adopt(next){
  const changed=(next?.id||'guest')!==who();identity=next;blocked=false;
  try{memos=read();}catch{memos=core.blank();blocked=true;}
  if(changed)window.dispatchEvent(new CustomEvent('travel-memos-account-change'));
  announce();
 }
 function remembered(){try{const x=JSON.parse(localStorage.getItem('travel-last-local-account')||'null');if(typeof x?.id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x.id)&&typeof x.name==='string')return {...x,offline:true};}catch{}return null;}
 async function request(path,method='GET',data){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{const r=await fetch('/api/cloud/'+path,{method,credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:method==='GET'?{}:{'Content-Type':'application/json','X-Travel-Request':'1'},body:data?JSON.stringify(data):undefined});const value=await r.json();if(!r.ok)throw Object.assign(new Error(value.error||'同步未完成'),{status:r.status,data:value});return value;}
  finally{clearTimeout(timeout);}
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(sync,1200);}
 async function connect(){
  const run=++generation;running=null;clearTimeout(timer);
  adopt(remembered());
  if(navigator.onLine===false){message('离线 · 修改保存在此设备','offline');return;}
  try{const me=await request('me');if(run!==generation)return;const next=me.user?{id:me.user.id,name:me.user.name}:null;try{localStorage.setItem('travel-last-local-account',JSON.stringify(next));}catch{}adopt(next);}
  catch{if(run===generation)message('暂时无法验证账号 · 修改保存在此设备','error');return;}
  if(blocked){message('本机备忘录无法读取，已停止写入以保留原记录','error');return;}
  if(!identity){message('未登录 · 保存在此设备，登录后可导入自己的账号','local');return;}
  return sync();
 }
 function sync(){
  if(running)return running;
  if(blocked||!identity||identity.offline||navigator.onLine===false)return Promise.resolve();
  const run=generation,account=who(),active=()=>run===generation&&account===who();
  const task=(async()=>{
   message('正在同步个人备忘录…','pending');let remote;
   try{
    for(let attempt=0;attempt<4&&active();attempt++){
     remote ||= await request('memos');if(!active())return;if(remote.accountId!==account)throw new Error('账号已切换');core.validate(remote.memos);
     save(core.merge(core.merge(read(),memos),remote.memos));
     if(core.same(memos,remote.memos)){message('已同步 · 仅自己可见','synced');return;}
     try{
      const saved=await request('memos','PUT',{accountId:account,baseRevision:remote.revision,memos:copy(memos),operationId:newId()});if(!active())return;if(saved.accountId!==account)throw new Error('账号已切换');core.validate(saved.memos);
      save(core.merge(saved.memos,core.merge(read(),memos)));
      if(core.same(memos,saved.memos)){message('已同步 · 仅自己可见','synced');return;}remote=saved;
     }catch(e){if(!active())return;if(e.status===409&&e.data?.memos){remote=e.data;continue;}throw e;}
    }
    if(active()){message('有新修改 · 等待重试','error');schedule();}
   }catch(e){if(!active())return;if(e.status===401)identity={...identity,offline:true};message(e.status===401?'登录已过期 · 本机修改保留，请重新登录':'同步未完成 · 本机修改保留，可点重试','error');}
  })();running=task;task.finally(()=>{if(running===task)running=null;});return task;
 }
 function edit(transform){
  if(blocked)throw new Error('本机记录无法读取，已停止写入');
  const next=core.merge(read(),memos);transform(next);save(next);
  message(identity?'已保存在此设备 · 等待同步':'已保存在此设备','pending');schedule();
 }
 const api={
  get value(){return copy(memos);},get identity(){return identity?{...identity}:null;},get syncState(){return syncState;},get status(){return status;},get blocked(){return blocked;},
  get guestCount(){try{return identity?core.live(read('guest')).length:0;}catch{return 0;}},
  upsert(item,expectedStamp){
   let copied=false;
   edit(next=>{
    const index=next.items.findIndex(x=>x.id===item.id),existing=next.items[index];
    copied=!!item.id&&expectedStamp!==undefined&&(!existing||existing.deleted||existing.updatedAt!==expectedStamp);
    const old=copied?null:existing;
    const value={...item,id:copied?newId():(item.id||newId()),createdAt:old?.createdAt||old?.updatedAt||Date.now(),recordedDate:old?core.recordedDate(old):core.today(),updatedAt:Math.max(Date.now(),(old?.updatedAt||0)+1)};
    delete value.deleted;
    if(!old)next.items.push(value);else next.items[index]=value;
   });
   return {copied};
  },
  remove(id){edit(next=>{const x=next.items.find(x=>x.id===id);if(x){x.recordedDate=core.recordedDate(x);x.createdAt=x.createdAt||x.updatedAt;x.deleted=true;x.updatedAt=Math.max(Date.now(),x.updatedAt+1);}});},
  restore(id){edit(next=>{const x=next.items.find(x=>x.id===id);if(x){x.recordedDate=core.recordedDate(x);x.createdAt=x.createdAt||x.updatedAt;delete x.deleted;x.updatedAt=Math.max(Date.now(),x.updatedAt+1);}});},
  importGuest(){if(identity&&!identity.offline)edit(next=>{next.items=core.merge(next,read('guest')).items;});},connect,sync
 };
 window.travelMemosStore=api;
 window.addEventListener('online',connect);
 window.addEventListener('travel-account-state',connect);
 window.addEventListener('storage',e=>{if(e.key==='travel-last-local-account'||e.key===null)connect();else if(e.key===key()){try{memos=core.merge(memos,read());announce();schedule();}catch{message('本机记录读取失败，暂未合并','error');}}});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')connect();});
 setInterval(()=>{if(document.visibilityState==='visible'){announce();connect();}},60000);
 connect();
})();
