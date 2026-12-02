(() => {
  const start=()=>{
    const route=window.TRIP;if(!route||!window.TravelRoutes)return;
    const $=id=>document.getElementById(id),dialog=$('ai-dialog');if(!dialog)return;
    const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let state=null,proposal=null,busy=false,epoch=0,operationId=null,savedRevision=null,actor=null;
    let canDismiss=false,generating=false,remembered=null;
    const launcher=$('ai-open'),launcherLabel=launcher.textContent;
    const status=t=>$('ai-status').textContent=t;
    const endpoint='/api/cloud/routes/'+route.slug;
    async function api(url,data){
      const response=await fetch(url,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:data?{'Content-Type':'application/json','X-Travel-Request':'1'}:{},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(28000)});
      const result=await response.json();if(!response.ok)throw Object.assign(new Error(result.error||'操作暂未完成'),{status:response.status});return result;
    }
    function lock(value,dismissible=false){
      busy=value;canDismiss=value&&dismissible;
      dialog.setAttribute('aria-busy',String(value));
      dialog.querySelectorAll('button,input,textarea').forEach(e=>e.disabled=value);
      $('ai-close').disabled=value&&!canDismiss;
      $('ai-generate').disabled=value||!state?.canEdit;
    }
    function remember(){
      if(!actor || !state?.canEdit)return;
      remembered={actor,revision:state.revision,instruction:$('ai-instruction').value,stays:$('ai-lock-stays').checked,proposal,id:operationId,message:$('ai-status').textContent,at:Date.now()};
    }
    function reset(){epoch++;generating=false;launcher.textContent=launcherLabel;proposal=null;state=null;operationId=null;savedRevision=null;actor=null;$('ai-results').replaceChildren();$('ai-instruction').value='';$('ai-login').hidden=true;$('ai-login-password').value='';$('ai-form').hidden=false;$('ai-apply').hidden=true;$('ai-undo').hidden=true;$('ai-undo').dataset.confirmed='false';$('ai-undo').textContent='撤销本次修改';$('ai-reload').hidden=true;status('');lock(false);}
    async function open(){
      if(window.TravelRouteEditor?.hasDraft()){window.TravelMotion.showUndoToast('请先保存或取消正在编辑的行程，再使用 AI。');return;}
      if(generating){if(!dialog.open)dialog.showModal();return;}
      reset();dialog.showModal();const run=epoch;lock(true,true);status('正在读取最新行程…');
      try{
        const current=await api('/api/cloud/me');if(run!==epoch)return;actor=current.user?.id;
        const latest=await window.TravelRoutes.load(route.slug,{required:true});if(run!==epoch)return;state=latest;
        if(!state.canEdit || (current.user?.role && current.user.role!=='admin')){state={...state,canEdit:false};$('ai-login').hidden=false;$('ai-form').hidden=true;status('仅管理账号可以调整共享行程，请先登录。');return;}
        const data=await api('/api/cloud/ai/status');if(run!==epoch)return;
        if(!data.config.available){state={...state,canEdit:false};status(data.config.budgetReady===false?'AI 预算已启用，请先补全服务端单价配置。':data.config.enabled?'AI 尚未配置密钥，请在服务端完成配置后使用。':'AI 调整已暂停。');return;}
        status('');
        if(remembered && remembered.actor===actor){
          $('ai-instruction').value=remembered.instruction;$('ai-lock-stays').checked=remembered.stays;
          if(remembered.revision===state.revision && Date.now()-remembered.at<30*60000){
            proposal=remembered.proposal;operationId=remembered.id;
            if(proposal?.expiresAt && proposal.expiresAt<=Date.now()){proposal=null;status('建议已过期，可使用原要求重新生成。');}
            else if(proposal)render();
            else status(remembered.message);
          }
        }
      }catch(e){if(run===epoch)status(e.message);}finally{if(run===epoch){lock(false);if(dialog.open && state?.canEdit)$('ai-instruction').focus();}}
    }
    const labels={n:'名称',x:'备注',address:'地址',mapUrl:'地图链接',ll:'坐标',stay:'停留',drive:'到达车程',bed:'住宿',pri:'可选安排',close:'关门时间',category:'分类'};
    const fmt=(k,v)=>v==null?(k==='ll'?'位置待确认':k==='drive'?'待确认':'未填写'):k==='bed'?(v?'是':'否'):['stay','drive'].includes(k)?v+' 分钟':k==='category'?(route.destination?.categories?.find(c=>c.id===v)?.label||v):Array.isArray(v)?v.join(', '):String(v);
    function side(value){return `<p class="ai-day-meta">${esc(value.title)} · 出发 ${esc(value.start||'待确认')}</p><ol>${value.stops.map(s=>`<li><strong>${esc(s.n)}${s.bed?' · 住宿':''}</strong><dl>${Object.entries(labels).filter(([k])=>k!=='n').map(([k,label])=>`<div><dt>${label}</dt><dd>${esc(fmt(k,s[k]))}</dd></div>`).join('')}</dl></li>`).join('')}</ol>`;}
    function render(){
      $('ai-results').innerHTML=`<h3>修改建议</h3><p class="ai-summary">${esc(proposal.summary)}</p><ul class="ai-warnings">${proposal.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul><p>${proposal.changes.length?'以下日期有改动。展开后可逐项查看原安排与新安排。':'没有待保存的改动，可以补充要求后重新生成。'}</p>${proposal.changes.map(c=>`<details class="ai-change"><summary>第 ${c.day+1} 天 · ${esc(c.date)} <span>查看前后对比</span></summary><div class="ai-compare"><section><h4>原安排</h4>${side(c.before)}</section><section><h4>建议安排</h4>${side(c.after)}</section></div></details>`).join('')}`;
      if(!proposal.warnings.length)$('ai-results').querySelector('.ai-warnings').remove();
      window.TravelMotion?.enter($('ai-results'),4);
      $('ai-apply').hidden=!proposal.changes.length;$('ai-apply').textContent='确认应用到共享行程';
      status('建议保留 30 分钟。确认后，所有同行人都会看到新的行程。');
    }
    $('ai-open').onclick=open;
    $('ai-login').onsubmit=async event=>{
      event.preventDefault();if(busy)return;const run=epoch;lock(true);status('正在登录…');
      try{
        const result=await api('/api/cloud/login',{name:$('ai-login-name').value,password:$('ai-login-password').value});
        if(run!==epoch)return;$('ai-login-password').value='';
        if(result.user?.role!=='admin'){status('此账号没有管理权限，请使用管理账号。');return;}
        dialog.close();await open();
      }catch(e){if(run===epoch)status(e.message);}finally{if(run===epoch){$('ai-login-password').value='';lock(false);}}
    };
    function dismiss(){
      if(busy&&!canDismiss)return;
      if(savedRevision!==null){location.reload();return;}
      if(generating){dialog.close();launcher.textContent='AI 正在生成…';return;}
      if(!busy)remember();dialog.close();reset();
    }
    $('ai-close').onclick=dismiss;
    dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    $('ai-instruction').addEventListener('input',()=>{operationId=null;proposal=null;$('ai-results').replaceChildren();$('ai-apply').hidden=true;});
    $('ai-lock-stays').addEventListener('change',()=>{operationId=null;proposal=null;$('ai-results').replaceChildren();$('ai-apply').hidden=true;});
    $('ai-form').onsubmit=async e=>{
      e.preventDefault();if(busy||!state?.canEdit)return;
      const run=epoch;generating=true;lock(true,true);proposal=null;$('ai-results').replaceChildren();$('ai-apply').hidden=true;status('正在整理修改建议，通常需要十几秒…');operationId||=crypto.randomUUID();
      try{const result=await api(endpoint+'/ai/propose',{instruction:$('ai-instruction').value,baseRevision:state.revision,lockStays:$('ai-lock-stays').checked,operationId});if(run!==epoch)return;proposal=result;operationId=null;render();}
      catch(error){if(run!==epoch)return;status(error.message);if(error.status)operationId=null;if(error.status===409){$('ai-reload').hidden=false;$('ai-reload').textContent='载入最新行程';}if([401,403].includes(error.status)){state=null;$('ai-results').replaceChildren();}}
      finally{
        if(run===epoch){
          generating=false;lock(false);
          if(!dialog.open){remember();launcher.textContent=proposal?'查看 AI 建议':'继续 AI 调整';}
        }
      }
    };
    $('ai-apply').onclick=async()=>{
      if(busy||!proposal)return;const run=epoch;lock(true);status('正在保存已确认的修改…');
      try{const result=await api(endpoint+'/ai/apply',{proposalId:proposal.id});if(run!==epoch)return;savedRevision=result.revision;$('ai-form').hidden=true;$('ai-apply').hidden=true;$('ai-undo').hidden=false;$('ai-reload').hidden=false;$('ai-reload').textContent='查看更新后的行程';status('已保存，版本 '+savedRevision+'。'+(result.auditSaved===false?'调用记录的应用状态暂未更新。':''));}
      catch(e){if(run===epoch){status(e.message);if([409,410].includes(e.status)){$('ai-apply').hidden=true;$('ai-reload').hidden=false;}if([401,403,404].includes(e.status)){proposal=null;$('ai-results').replaceChildren();$('ai-apply').hidden=true;}}}
      finally{if(run===epoch)lock(false);}
    };
    $('ai-reload').onclick=()=>location.reload();
    $('ai-undo').onclick=async()=>{
      if(busy||savedRevision===null)return;
      if($('ai-undo').dataset.confirmed!=='true'){$('ai-undo').dataset.confirmed='true';$('ai-undo').textContent='确认撤销本次修改';status('恢复生成前的整趟行程。本次修改仍保留在历史记录中。');return;}
      const run=epoch;lock(true);
      try{await api(endpoint,{baseRevision:savedRevision,restoreRevision:proposal.baseRevision,operationId:crypto.randomUUID()});if(run===epoch)location.reload();}
      catch(e){if(run===epoch)status(e.message);}finally{if(run===epoch)lock(false);}
    };
    function clearAccount(){remembered=null;reset();if(dialog.open)dialog.close();}
    const showLauncher=session=>{launcher.hidden=session?.user?.role!=='admin';};
    if(window.TravelSession)showLauncher(window.TravelSession);
    window.addEventListener('travel-session-verified',event=>{
      showLauncher(event.detail);
      if(event.detail?.user?.role!=='admin' || (actor && actor!==event.detail?.user?.id) || (remembered && remembered.actor!==event.detail?.user?.id))clearAccount();
    });
    window.addEventListener('travel-account-switched',clearAccount);
    window.addEventListener('travel-account-state',e=>{if(actor&&e.detail?.id!==actor)clearAccount();});
  };
  if(window.travelRouteReady)window.travelRouteReady.then(start);else start();
})();
