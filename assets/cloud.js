import {mergeRecords,sameRecord} from './sync-merge.js';
const el=id=>document.getElementById(id), bridge=window.travelSyncBridge;
let user=null,epoch=0,working=false,timer=null,mode='login',base=[],revision=0,conflictCount=0,authIntent=0;
let offlineIdentity=null,retryTimer=null,retryDelay=5000,reconnecting=false;
const LAST_ACCOUNT='travel-last-local-account';
const isAdminPage=!!document.body?.hasAttribute('data-admin-page');
function rememberIdentity(next){try{localStorage.setItem(LAST_ACCOUNT,JSON.stringify(next?{id:next.id,name:next.name}:null));}catch{}}
function restoreLocalAccount(){
  if(document.body?.hasAttribute('data-admin-page'))return false;
  let last;try{last=JSON.parse(localStorage.getItem(LAST_ACCOUNT)||'null');}catch{return false;}
  if(!last||typeof last.id!=='string'||typeof last.name!=='string'||last.id.length>100||last.name.length>40)return false;
  // This selects existing local storage only. It never establishes authentication.
  offlineIdentity={id:last.id,name:last.name};bridge.switchAccount(offlineIdentity);window.travelShared?.setOfflineAccount?.(offlineIdentity);
  el('account-name').textContent='本机副本：'+last.name;
  el('account-open').textContent='重新连接账号';
  status('云端未连接 · 当前为 '+last.name+' 的本机副本，修改保留在此设备','offline');
  return true;
}
function retryLater(){
  clearTimeout(retryTimer);
  if(navigator.onLine===false)return;
  retryTimer=setTimeout(()=>{retryTimer=null;if(document.visibilityState==='hidden')return;if(user)synchronize();else reconnectAccount();},retryDelay);
  retryDelay=Math.min(retryDelay*2,60000);
}
let workerUpdate=null;
function updateWorker(){
  if(!workerUpdate){
    workerUpdate=navigator.serviceWorker.register('/sw.js?v=8',{updateViaCache:'none'});
    workerUpdate.catch(()=>{workerUpdate=null;});
  }
  return workerUpdate;
}
function privateNetworkReady(){
  if(!('serviceWorker' in navigator))return Promise.resolve();
  const sw=navigator.serviceWorker;
  const safe=()=>{if(!sw.controller)return true;const url=new URL(sw.controller.scriptURL);return url.pathname==='/sw.js'&&['4','5','6','7','8'].includes(url.searchParams.get('v'));};
  // Fresh pages have no intercepting worker; v4+ workers already bypass private APIs.
  if(safe()){updateWorker().catch(()=>{});return Promise.resolve();}
  // Only the original public-only worker must be replaced before using account APIs.
  return new Promise((resolve,reject)=>{
    const finish=error=>{clearTimeout(timer);sw.removeEventListener('controllerchange',changed);error?reject(error):resolve();};
    const changed=()=>{if(safe())finish();};
    const timer=setTimeout(()=>finish(new Error('旧版离线缓存未完成升级，请重试；本机记录仍保留')),10000);
    sw.addEventListener('controllerchange',changed);
    updateWorker().then(changed,error=>finish(error));changed();
  });
}
const status=(text,state='local')=>{
  const node=el('cloud-status');
  if(node.textContent!==text)node.textContent=text;
  node.title=text;node.setAttribute?.('data-state',state);node.setAttribute?.('data-sync-state',state);
  el('cloud-sync').hidden=isAdminPage || !user || state!=='error' || navigator.onLine===false;
};
const key=()=> 'travel-cloud-base:'+user.id;
function keepBase(){try{localStorage.setItem(key(),JSON.stringify({base,revision}));}catch{}}
function readBase(){try{const value=JSON.parse(localStorage.getItem(key())||'null');base=Array.isArray(value?.base)?value.base:[];revision=Number.isSafeInteger(value?.revision)?value.revision:0;}catch{base=[];revision=0;}}
async function api(path,{method='GET',data}={}){await privateNetworkReady();const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),path==='me'?6000:method==='GET'?12000:30000);try{const response=await fetch('/api/cloud/'+path,{method,credentials:'same-origin',cache:'no-store',headers:method==='GET'?{}:{'Content-Type':'application/json','X-Travel-Request':'1'},body:data?JSON.stringify(data):undefined,signal:controller.signal});let value;try{value=await response.json();}catch{throw Object.assign(new Error('云端响应异常，请稍后重试'),{status:response.status});}if(!response.ok){const error=new Error(value.error||'云同步暂不可用');error.status=response.status;error.data=value;throw error;}return value;}catch(error){if(error.name==='AbortError')throw new Error('连接超时，本机修改仍保留');throw error;}finally{clearTimeout(timeout);}}
function announceAccount(){window.dispatchEvent(new CustomEvent('travel-account-state',{detail:user}));}
function setUser(next){clearTimeout(retryTimer);retryDelay=5000;offlineIdentity=null;rememberIdentity(next);epoch++;clearTimeout(timer);user=next;base=[];revision=0;conflictCount=0;window.travelShared?.setAccount(user);bridge.switchAccount(user);el('account-name').textContent=user?'账号：'+user.name:'本机旅行';el('account-open').hidden=false;el('account-open').textContent=user?user.name+' · 账号':'登录 / 注册';el('account-session').hidden=!user;el('account-session-name').textContent=user?'当前账号：'+user.name:'';el('account-logout').hidden=!user;el('cloud-sync').hidden=true;el('guest-import').hidden=!user||!bridge.getGuestRecords().length;el('account-admin').hidden=user?.role!=='admin';if(user)readBase();else status('未登录 · 旅行保存在本机');if(isAdminPage){el('cloud-sync').hidden=true;el('guest-import').hidden=true;status(user?'已登录 · '+(user.role==='admin'?'管理账号':'普通账号'):'请登录管理账号');}announceAccount();}
function equivalent(a,b){return a.length===b.length&&a.every(record=>sameRecord(record,b.find(item=>item.id===record.id)));}
async function synchronize(){
  if(isAdminPage){status(user?'已登录 · '+(user.role==='admin'?'管理账号':'普通账号'):'请登录管理账号');return;}
  if(!user||working)return;const run=epoch;working=true;el('cloud-sync').disabled=true;status('正在同步…','pending');
  try{
    let sharedFailed=false;await window.travelShared?.refresh().catch(()=>{sharedFailed=true;});if(run!==epoch)return;
    const synced=()=>{if(sharedFailed){status("个人旅行已同步 · 共享账本暂时无法加载",'error');retryLater();}else status(conflictCount?"已同步 · 已保留 "+conflictCount+" 份冲突副本":"已同步到云端",'synced');};
    for(let attempt=0;attempt<4;attempt++){
      const remote=await api('vault');if(run!==epoch)return;
      if(!bridge.validRecords(remote.vault.records))throw new Error('云端旅行格式不兼容，请保留本机备份');
      const merged=mergeRecords(base,bridge.getRecords(),remote.vault.records);conflictCount+=merged.conflicts.length;
      bridge.replaceRecords(merged.records,merged.conflicts);base=remote.vault.records;revision=remote.revision;keepBase();
      if(equivalent(merged.records,remote.vault.records)){synced();return;}
      const outgoing=structuredClone(merged.records);
      try{
        const saved=await api('vault',{method:'PUT',data:{baseRevision:revision,operationId:crypto.randomUUID(),vault:{schema:1,records:outgoing}}});if(run!==epoch)return;
        base=saved.vault.records;revision=saved.revision;keepBase();
        if(!equivalent(bridge.getRecords(),outgoing)){status('新修改待同步','pending');schedule();}else synced();return;
      }catch(error){if(error.status!==409)throw error;}
    }
    throw new Error('其他设备正在修改，请稍后重试；本机内容已保留');
  }catch(error){if(run!==epoch)return;if(!error.status||error.status>=500)retryLater();status(error.status===401?'登录已过期 · 点账号重新登录，本机修改仍保留':navigator.onLine?'同步未完成：'+error.message:'离线中 · 修改保留在本机',navigator.onLine?'error':'offline');}
  finally{working=false;el('cloud-sync').disabled=false;if(run!==epoch&&user)schedule();}
}
function schedule(){if(isAdminPage)return;clearTimeout(timer);if(offlineIdentity){status("本机修改已保留 · 联网后验证账号再同步",'offline');retryLater();}if(user){status('有修改 · 等待同步','pending');timer=setTimeout(synchronize,1800);}}
function closeAccount(){el('account-dialog').close?.();el('account-form').hidden=true;el('account-password').value='';el('account-recovery').value='';}
function setMode(next){
  if(el('account-submit').disabled || (el('account-dialog').open && !el('account-form').hidden && next===mode))return;
  if(mode!==next && el('account-dialog').open){
    el('account-password').value='';el('account-recovery').value='';
    el('account-password').type='password';el('account-show-password').textContent='显示';
    el('account-show-password').setAttribute?.('aria-label','显示密码');el('account-show-password').setAttribute?.('aria-pressed','false');
  }
  mode=next;el("account-session").hidden=true;el('recovery-result').hidden=true;el('account-form').hidden=false;
  el('account-heading').textContent={login:'欢迎回来',register:'带上你的旅行账本',recover:'找回旅行账号'}[mode];
  el('account-description').textContent={login:'登录后，在不同设备上接着记录。',register:'创建一个账号，让每段旅程都有自己的账本。',recover:'填入账号名、恢复码或临时重置码，再设置新密码。'}[mode];
  el('account-submit').textContent={login:'登录',register:'创建账号并登录',recover:'重置密码并登录'}[mode];
  el('account-login-mode').setAttribute?.('aria-pressed',String(mode==='login'));
  el('account-register').setAttribute?.('aria-pressed',String(mode==='register'));
  el('recovery-field').hidden=mode!=='recover';el('account-recovery').required=mode==='recover';
  el('account-recover').hidden=mode!=='login';
  el('account-username-hint').hidden=mode!=='register';el('account-password-hint').hidden=mode==='login';
  el('account-password-label').textContent=mode==='recover'?'新密码':'密码';
  el('account-password').autocomplete=mode==='login'?'current-password':'new-password';
  el('account-error').textContent='';
  if(!el('account-dialog').open)el('account-dialog').showModal?.();
  el('account-username').focus?.();
}
el('account-open').onclick=()=>{if(!el('recovery-result').hidden){el('account-dialog').showModal?.();return;}if(user){el('account-form').hidden=true;el('account-session').hidden=false;el('account-dialog').showModal?.();}else setMode('login');};
el('account-switch').onclick=()=>setMode('login');
el('account-login-mode').onclick=()=>setMode('login');
el('account-register').onclick=()=>setMode('register');
el('account-recover').onclick=()=>setMode('recover');
el('account-cancel').onclick=closeAccount;
el('account-dialog').addEventListener?.('cancel',()=>{el('account-password').value='';el('account-recovery').value='';});
el('account-show-password').onclick=()=>{const shown=el('account-password').type==='password';el('account-password').type=shown?'text':'password';el('account-show-password').textContent=shown?'隐藏':'显示';el('account-show-password').setAttribute?.('aria-label',shown?'隐藏密码':'显示密码');el('account-show-password').setAttribute?.('aria-pressed',String(shown));};
el('account-form').onsubmit=async event=>{
  event.preventDefault();if(el('account-submit').disabled)return;
  const name=el('account-username').value.trim().toLowerCase(),password=el('account-password').value,recoveryCode=el('account-recovery').value.trim();
  const invalid=(message,id)=>{el('account-error').textContent=message;el(id).focus?.();};
  if(!/^[a-z0-9][a-z0-9_-]{3,39}$/.test(name))return invalid('账号名需为 4–40 位英文字母、数字、下划线或短横线，首位为字母或数字。','account-username');
  if(password.length<6||password.length>128)return invalid('密码需为 6–128 位，请检查后再试。','account-password');
  if(mode==='recover'&&!recoveryCode)return invalid('请填写恢复码或管理员提供的临时重置码。','account-recovery');
  const intent=++authIntent,submittedMode=mode;
  el('account-submit').disabled=true;el('account-submit').textContent='正在'+(mode==='register'?'创建账号':mode==='recover'?'重置密码':'登录')+'…';el('account-error').textContent='';
  try{
    const result=await api(submittedMode,{method:'POST',data:{name,password,recoveryCode}});if(intent!==authIntent)return;
    el('account-password').value='';el('account-recovery').value='';el('account-form').hidden=true;setUser(result.user);
    if(result.recoveryCode){el("account-session").hidden=true;el('recovery-code').textContent=result.recoveryCode;el('recovery-copy-status').textContent='';el('recovery-result').hidden=false;}else closeAccount();
    await synchronize();
  }catch(error){if(intent===authIntent)el('account-error').textContent=error.message;}
  finally{el('account-submit').disabled=false;el('account-submit').textContent={login:'登录',register:'创建账号并登录',recover:'重置密码并登录'}[mode];}
};
el('recovery-copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('recovery-code').textContent);el('recovery-copy-status').textContent='已复制，请保存在你自己的安全位置。';}catch{el('recovery-copy-status').textContent='请长按或选中上方恢复码，手动复制保存。';}};
el('recovery-done').onclick=()=>{el('recovery-code').textContent='';el('recovery-result').hidden=true;closeAccount();};
el('account-logout').onclick=async()=>{authIntent++;el('account-logout').disabled=true;try{await api('logout',{method:'POST',data:{}});setUser(null);el('recovery-code').textContent='';el('recovery-result').hidden=true;closeAccount();}catch{status('退出未完成，请联网后重试','error');}finally{el('account-logout').disabled=false;}};
el('cloud-sync').onclick=()=>{clearTimeout(retryTimer);retryDelay=5000;return synchronize();};
el('guest-import-button').onclick=()=>{if(!user)return;const copies=bridge.getGuestRecords().map(record=>({...record,id:crypto.randomUUID(),title:(record.title+'（本机导入）').slice(0,100),customTitle:true}));const all=[...bridge.getRecords(),...copies];if(all.length>100){status('导入后超过 100 趟，请先整理本机备份','error');return;}bridge.replaceRecords(all);el('guest-import').hidden=true;schedule();};
async function reconnectAccount(){
  if(reconnecting)return;reconnecting=true;const intent=authIntent;
  try{const result=await api("me");if(intent!==authIntent)return;retryDelay=5000;clearTimeout(retryTimer);
    if(result.user){setUser(result.user);await synchronize();}
    else{setUser(null);status(isAdminPage?"请登录管理账号":"仅存本机 · 登录后可同步");}
  }catch{if(intent===authIntent){if(!user&&!offlineIdentity)restoreLocalAccount();if(!offlineIdentity)status(isAdminPage?"暂时无法验证账号，请联网后重试":"暂时无法连接云端 · 可继续编辑本机旅行",'error');retryLater();}}
  finally{reconnecting=false;}
}
window.addEventListener("travel-local-change",schedule);
window.addEventListener("online",()=>{retryDelay=5000;clearTimeout(retryTimer);if(user)synchronize();else reconnectAccount();});
window.addEventListener("offline",()=>{clearTimeout(retryTimer);if(user||offlineIdentity)status("离线中 · 修改保留在本机",'offline');});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){if(user)synchronize();else if(offlineIdentity)reconnectAccount();}});
window.travelShared?.configure({api,synchronize});
window.dispatchEvent(new Event("travel-account-client-ready"));
if(navigator.onLine===false){restoreLocalAccount();}else await reconnectAccount();
announceAccount();
