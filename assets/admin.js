(() => {
  const el=id=>document.getElementById(id);
  const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let user=null,generation=0,cursor='',nextCursor=null,pending=null,working=false,resetTimer=null;
  async function api(path,method='GET',data){
    const response=await fetch('/api/cloud/admin/'+path,{method,credentials:'same-origin',cache:'no-store',headers:method==='GET'?{}:{'Content-Type':'application/json','X-Travel-Request':'1'},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(30000)});
    const result=await response.json();if(!response.ok)throw Object.assign(new Error(result.error||'管理台暂不可用'),{status:response.status});return result;
  }
  function clearReset(){
    clearTimeout(resetTimer);resetTimer=null;
    for(const id of ['ad-reset-code','ad-reset-for','ad-reset-expiry','ad-reset-copy-status'])el(id).textContent='';
    el('ad-reset-copy').disabled=false;
  }
  function clear(){
    generation++;user=null;pending=null;cursor='';nextCursor=null;
    el('ad-users').replaceChildren();el('ad-stats').replaceChildren();el('ad-content').hidden=true;el('ad-access').hidden=false;
    el('ad-access-message').textContent='使用管理账号登录后，即可查看管理台。';
    el('ad-confirm').close();el('ad-reset-result').close();clearReset();el('ad-status').textContent='';
  }
  function accessError(error){if(error.status===401||error.status===403){clear();el('ad-access-message').textContent=error.message;return true;}return false;}
  async function load(){
    if(user?.role!=='admin'||working)return;
    const run=++generation;el('ad-status').textContent='正在读取账号…';el('ad-refresh').disabled=true;el('ad-next').disabled=true;el('ad-first').disabled=true;
    try{
      const data=await api('users'+(cursor?'?cursor='+encodeURIComponent(cursor):''));if(run!==generation)return;
      const stats=[['本页账号',data.users.length],['本页旅行 / 账本',data.users.reduce((s,u)=>s+u.tripCount,0)],['本页费用记录',data.users.reduce((s,u)=>s+u.expenseCount,0)]];
      el('ad-stats').innerHTML=stats.map(([label,value])=>'<div class="ad-stat"><span>'+label+'</span><strong>'+value+'</strong></div>').join('');
      el('ad-users').innerHTML=data.users.map(u=>{
        const name=esc(u.name);
        const actions=u.role==='admin'?'<span class="ad-admin-label">管理账号</span>':'<div class="ad-row-actions"><button type="button" data-name="'+name+'" data-action="status" data-disabled="'+String(!u.disabled)+'" class="'+(u.disabled?'':'ad-stop')+'">'+(u.disabled?'恢复账号':'停用账号')+'</button>'+(u.disabled?'':'<button type="button" data-name="'+name+'" data-action="reset">生成重置码</button>')+'</div>';
        return '<tr><td data-label="账号"><strong>'+name+'</strong><small>'+(u.role==='admin'?'管理员':'普通账号')+'</small></td><td data-label="注册时间">'+esc(new Date(u.createdAt).toLocaleDateString('zh-CN'))+'</td><td data-label="旅行 / 账本">'+u.tripCount+'</td><td data-label="费用记录">'+u.expenseCount+'</td><td data-label="状态"><span class="ad-badge '+(u.disabled?'off':'')+'">'+(u.disabled?'已停用':'正常')+'</span></td><td data-label="操作">'+actions+'</td></tr>';
      }).join('')||'<tr><td colspan="6">没有账号记录。</td></tr>';
      nextCursor=data.nextCursor;el('ad-next').hidden=!nextCursor;el('ad-first').hidden=!cursor;
      el('ad-status').textContent='列表已更新 · '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
    }catch(error){if(run===generation&&!accessError(error))el('ad-status').textContent=error.message;}
    finally{if(run===generation){el('ad-refresh').disabled=false;el('ad-next').disabled=false;el('ad-first').disabled=false;}}
  }
  window.addEventListener('travel-account-switched',clear);
  window.addEventListener('travel-account-state',event=>{
    const next=event.detail;if(next?.id===user?.id&&next?.role===user?.role)return;
    clear();user=next;
    el('ad-access-message').textContent=user?'当前账号没有管理权限，请切换到管理账号。':'使用管理账号登录后，即可查看管理台。';
    if(user?.role==='admin'){el('ad-content').hidden=false;el('ad-access').hidden=true;load();}
  });
  el('ad-login').onclick=()=>el('account-open').click();
  el('ad-refresh').onclick=load;
  el('ad-next').onclick=()=>{if(nextCursor){cursor=nextCursor;load();}};
  el('ad-first').onclick=()=>{cursor='';load();};
  el('ad-users').onclick=event=>{
    const button=event.target.closest('[data-name]');if(!button||working)return;
    pending={name:button.dataset.name,disabled:button.dataset.disabled==='true',action:button.dataset.action};
    const reset=pending.action==='reset';
    el('ad-confirm-title').textContent=(reset?'为账号生成重置码：':pending.disabled?'停用账号：':'恢复账号：')+pending.name;
    el('ad-confirm-copy').textContent=reset?'请先确认请求找回的是账号本人。生成的重置码 30 分钟内有效、仅可用一次，再次生成会使之前的重置码失效。用户完成重置前，当前密码和登录不变。':pending.disabled?'这个账号的现有登录将失效，无法登录或同步。已有旅行和账目会保留，之后可以恢复。':'这个账号可以重新登录并继续使用原来的旅行和账本。';
    el('ad-confirm-submit').textContent=reset?'已核实本人，生成重置码':pending.disabled?'确认停用':'恢复使用';
    el('ad-confirm-error').textContent='';el('ad-confirm').showModal();
  };
  el('ad-confirm-cancel').onclick=()=>{pending=null;el('ad-confirm').close();};
  el('ad-confirm').addEventListener('cancel',event=>{if(working)event.preventDefault();else pending=null;});
  el('ad-confirm-submit').onclick=async()=>{
    if(!pending||working)return;working=true;const change={...pending},run=generation,actor=user;
    el('ad-confirm-submit').disabled=true;el('ad-confirm-cancel').disabled=true;el('ad-confirm-error').textContent='';
    try{
      const result=await api(change.action==='reset'?'reset-code':'status','POST',change.action==='reset'?{name:change.name}:{name:change.name,disabled:change.disabled});
      if(run!==generation)return;
      el('ad-confirm').close();pending=null;
      if(change.action==='reset'){
        clearReset();el('ad-reset-for').textContent='账号：'+result.name;
        el('ad-reset-code').textContent=result.resetCode;
        el('ad-reset-expiry').textContent='有效至 '+new Date(result.expiresAt).toLocaleString('zh-CN')+'（本机时间）';
        el('ad-reset-result').showModal();
        resetTimer=setTimeout(()=>{el('ad-reset-code').textContent='重置码已到期';el('ad-reset-copy').disabled=true;el('ad-reset-copy-status').textContent='请关闭后重新生成。';},Math.max(0,Date.parse(result.expiresAt)-Date.now()));
      }else{working=false;await load();}
    }catch(error){if(run===generation)el('ad-confirm-error').textContent=error.message;}
    finally{working=false;el('ad-confirm-submit').disabled=false;el('ad-confirm-cancel').disabled=false;if(user!==actor&&user?.role==='admin')load();}
  };
  el('ad-reset-copy').onclick=async()=>{
    const code=el('ad-reset-code').textContent,run=generation;if(!code.startsWith('reset_'))return;
    try{await navigator.clipboard.writeText(code);if(run===generation&&el('ad-reset-result').open)el('ad-reset-copy-status').textContent='已复制，请私下交给账号本人。';}
    catch{if(run===generation&&el('ad-reset-result').open)el('ad-reset-copy-status').textContent='无法自动复制，请选中上方重置码手动复制。';}
  };
  el('ad-reset-done').onclick=()=>{clearReset();el('ad-reset-result').close();};
  el('ad-reset-result').addEventListener('close',clearReset);
  el('ad-reset-result').addEventListener('cancel',clearReset);
})();
