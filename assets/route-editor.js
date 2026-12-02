(() => {
 const start=()=>{
  const route=window.TRIP;if(!route||!window.TravelRoutes)return;
  const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  let state=window.TravelRoutes.state(route.slug),active=null,busy=false,dirty=false,operationId=null;
  const holders=[];
  window.TravelRouteEditor={hasDraft:()=>dirty||busy};
  const clone=value=>JSON.parse(JSON.stringify(value));
  const categories=route.destination?.categories||[];
  async function api(path,{method='GET',data}={}){
    const response=await fetch('/api/cloud/'+path,{method,credentials:'same-origin',cache:'no-store',headers:method==='GET'?{}:{'Content-Type':'application/json','X-Travel-Request':'1'},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(20000)});
    const value=await response.json();if(!response.ok)throw Object.assign(new Error(value.error||'操作未完成，请重试'),{status:response.status});return value;
  }
  const endpoint='routes/'+route.slug;
  function markDirty(){dirty=true;operationId=null;}
  function message(text){if(active)active.host.querySelector('.re-status').textContent=text;}
  function frame(index){
    const host=holders[index];host.hidden=false;
    host.innerHTML=`<h3>${esc(route.days[index].d)} · 编辑安排</h3><p>更改会保存到这趟行程。入住密码、订单号请放在私人入住资料里。</p><div class="re-body"></div><p class="re-status" role="status" aria-live="polite"></p>`;
    active={index,host,expanded:new Set(),draft:null,history:null};
    return host.querySelector('.re-body');
  }
  function close(){if(!active)return;const index=active.index;active.host.hidden=true;active.host.replaceChildren();active=null;dirty=false;operationId=null;document.querySelector(`[data-edit-day="${index}"]`)?.focus();}
  function cancel(){if(busy)return;if(dirty){message('有未保存的修改。');const foot=active.host.querySelector('.re-footer');if(!foot.querySelector('[data-action=discard]'))foot.insertAdjacentHTML('beforeend','<button type="button" data-action="discard">放弃修改</button>');return;}close();}
  function auth(body){
    body.innerHTML=`<form class="re-login"><p>使用管理账号登录后即可编辑，同行人可以正常查看。</p><div class="re-top"><label>账号<input name="name" autocomplete="username" autocapitalize="none" required maxlength="40"></label><label>密码<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label></div><div class="re-footer"><button type="button" data-action="cancel">取消</button><button class="re-primary" type="submit">登录并编辑</button></div></form>`;
    body.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();if(busy)return;busy=true;const button=event.target.querySelector('[type=submit]');button.disabled=true;message('正在登录…');
      try{
        const data=new FormData(event.target);await api('login',{method:'POST',data:{name:data.get('name'),password:data.get('password')}});event.target.querySelector('[name=password]').value='';
        state=await window.TravelRoutes.load(route.slug,{required:true});
        if(!state.canEdit){message('此账号只有查看权限，请使用管理账号登录。');return;}
        if(state.revision!==(window.TravelRoutes.initialRevision??0)){message('行程已有更新，重新载入后即可编辑。');body.innerHTML='<button type="button" data-action="reload">载入最新行程</button>';return;}
        beginDraft();
      }catch(error){message(error.message);}finally{busy=false;if(button.isConnected)button.disabled=false;}
    });
  }
  async function open(index){
    if(busy)return;if(active){if(active.index===index){cancel();return;}if(dirty){window.travelTrip?.showDay(active.index);message('请先保存或取消当前日期的修改。');window.TravelMotion?.safeScrollIntoView(active.host,{block:'nearest'});return;}close();}
    const body=frame(index);busy=true;message('正在检查编辑权限…');
    try{
      state=await window.TravelRoutes.load(route.slug,{required:true});
      if(state.revision!==window.TravelRoutes.initialRevision){body.innerHTML='<button type="button" data-action="reload">载入最新行程</button>';message('行程已更新，请先载入最新安排。');}
      else if(state.canEdit)beginDraft();else {auth(body);message('');}
    }catch(error){body.innerHTML='<button type="button" data-action="cancel">关闭</button>';message('暂时无法连接，联网后再编辑。现有行程仍可查看。');}
    finally{busy=false;window.TravelMotion?.safeScrollIntoView(active?.host,{block:'nearest'});}
  }
  function beginDraft(){active.draft=clone(route.days[active.index]);active.expanded.clear();dirty=false;operationId=null;render();message('');}
  function coordinateText(s){return s.ll?.join(', ')||'';}
  function fields(s){return `<div class="re-fields" data-fields="${esc(s.id)}" ${active.expanded.has(s.id)?'':'hidden'}>
    <label>名称<input data-field="n" value="${esc(s.n)}" maxlength="160" required></label>
    <label>地址<input data-field="address" value="${esc(s.address||'')}" maxlength="300" placeholder="街道、城市或完整地址"></label>
    <label>地图链接<input data-field="mapUrl" type="url" value="${esc(s.mapUrl||'')}" maxlength="1500" placeholder="粘贴 Google 或 Apple 地图链接"></label>
    <details><summary>地图位置${s.ll?' · 已定位':' · 待确认'}</summary><label>坐标（纬度, 经度）<input data-field="coordinates" value="${esc(coordinateText(s))}" placeholder="例如 64.1427, -21.9134"></label><p>含坐标的地图链接可自动识别。短链接可用于打开地图，补齐坐标后才会显示站内地图标记。</p></details>
    <div class="re-pair"><label>停留（分钟）<input data-field="stay" type="number" inputmode="numeric" min="0" max="1440" value="${s.stay??''}"></label><label>到此处路程（分钟）<input data-field="drive" type="number" inputmode="numeric" min="0" max="1440" value="${s.drive??''}" placeholder="待确认"></label></div>
    <div class="re-pair"><label>地点分类<select data-field="category">${categories.filter(c=>c.id!=='other').map(c=>`<option value="${esc(c.id)}" ${s.category===c.id?'selected':''}>${esc(c.label)}</option>`).join('')}<option value="other" ${s.category==='other'||!categories.some(c=>c.id===s.category)?'selected':''}>其他</option></select></label><label>关门时间（可选）<input type="time" data-field="close" value="${esc(s.close||'')}"></label></div>
    <label class="re-check"><input type="checkbox" data-field="bed" ${s.bed?'checked':''}>当晚住宿</label>
    <label class="re-check"><input type="checkbox" data-field="pri" ${s.pri==='opt'?'checked':''}>可选停留</label>
    <label>备注<textarea data-field="x" maxlength="2000" placeholder="吃什么、注意事项或预约时间">${esc(s.x)}</textarea></label>
  </div>`;}
  function render(){
    const {draft,host}=active;
    const markup=`<div class="re-top"><label>当天主题<input data-day-field="t" maxlength="120" value="${esc(draft.t)}"></label><label>出发时间<input type="time" required data-day-field="start" value="${esc(draft.start||'')}"></label></div>
      <div class="re-stops">${draft.s.map((s,i)=>`<article class="re-stop" data-row-key="${esc(s.id)}" data-id="${esc(s.id)}"><div class="re-stop-head"><button type="button" data-action="expand" aria-expanded="${active.expanded.has(s.id)}">${i+1}. ${esc(s.n||'新地点')}${s.bed?' · 住宿':''}</button><button type="button" data-action="up" aria-label="上移${esc(s.n)}" ${i===0?'disabled':''}>↑</button><button type="button" data-action="down" aria-label="下移${esc(s.n)}" ${i===draft.s.length-1?'disabled':''}>↓</button><button type="button" data-action="remove" class="re-remove" aria-label="移除${esc(s.n)}">移除</button></div>${fields(s)}</article>`).join('')}</div>
      <div class="re-footer"><button type="button" data-action="add">＋ 新增地点</button><button type="button" data-action="cancel">取消</button><button type="button" class="re-primary" data-action="save">保存行程</button></div>
      <div class="re-history"><button type="button" data-action="history" aria-expanded="false">查看历史版本</button><div class="re-history-body"></div></div>`;
    const body=host.querySelector('.re-body');
    if(window.TravelMotion)window.TravelMotion.flipList(body.querySelectorAll('.re-stop'),()=>window.TravelMotion.patchMarkup(body,markup));
    else body.innerHTML=markup;
  }
  function coordinates(value){
    const raw=value.trim(),pair=raw.match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);let match=pair;
    if(!match){try{const u=new URL(raw);if(!/(^|\.)(google\.[a-z.]+|maps\.apple\.com)$/.test(u.hostname))return null;const text=decodeURIComponent(u.href);match=text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)||text.match(/[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);}catch{return null;}}
    if(!match)return null;const ll=[Number(match[1]),Number(match[2])];return Math.abs(ll[0])<=90&&Math.abs(ll[1])<=180?ll:null;
  }
  function input(event){
    if(!active?.draft||busy)return;const el=event.target,field=el.dataset.field,dayField=el.dataset.dayField;if(!field&&!dayField)return;
    if(dayField)active.draft[dayField]=el.value;
    else {
      const s=active.draft.s.find(s=>s.id===el.closest('[data-id]').dataset.id),index=active.draft.s.indexOf(s);
      if(field==='coordinates'){s.ll=coordinates(el.value);el.setCustomValidity(el.value&&!s.ll?'请填写有效的纬度, 经度':'');}
      else if(field==='bed')s.bed=el.checked;
      else if(field==='pri')s.pri=el.checked?'opt':undefined;
      else if(['drive','stay'].includes(field)){s[field]=el.value===''?undefined:Number(el.value);if(field==='drive')s.driveConfirmed=el.value!=='';}
      else {s[field]=el.value;if(['n','address','mapUrl'].includes(field)){s.ll=field==='mapUrl'?coordinates(el.value):null;const coord=el.closest('[data-id]').querySelector('[data-field=coordinates]');coord.value=coordinateText(s);coord.setCustomValidity('');}}
      if(['n','address','mapUrl','coordinates'].includes(field)){
        delete s.drive;delete s.driveConfirmed;if(active.draft.s[index+1]){delete active.draft.s[index+1].drive;delete active.draft.s[index+1].driveConfirmed;}
        articlePosition(el,s);
        for(const id of [s.id,active.draft.s[index+1]?.id]){const input=active.host.querySelector(`[data-id="${id}"] [data-field=drive]`);if(input)input.value='';}
      }
      if(['n','bed'].includes(field))el.closest('[data-id]').querySelector('[data-action=expand]').textContent=`${index+1}. ${s.n||'新地点'}${s.bed?' · 住宿':''}`;
    }markDirty();
  }
  function articlePosition(el,s){el.closest('[data-id]').querySelector('details summary').textContent='地图位置 · '+(s.ll?'已定位':'待确认');}
  async function save(){
    if(busy)return;
    for(const input of active.host.querySelectorAll('input,textarea,select'))if(!input.checkValidity()){const fields=input.closest('.re-fields');
      if(fields){active.expanded.add(fields.dataset.fields);fields.hidden=false;fields.closest('article').querySelector('[data-action=expand]').setAttribute('aria-expanded','true');}
      input.closest('details')?.setAttribute('open','');input.reportValidity();return;}
    if(!active.draft.t.trim()||active.draft.s.some(s=>!s.n.trim())){message('请填写当天主题和每个地点的名称。');return;}
    busy=true;const locked=[...active.host.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled')];locked.forEach(e=>e.disabled=true);message('正在保存…');
    const days=clone(route.days);days[active.index]=active.draft;operationId||=crypto.randomUUID();
    try{await api(endpoint,{method:'PUT',data:{baseRevision:state.revision,operationId,days}});dirty=false;location.reload();}
    catch(error){message(error.message);if(error.status===409&&!active.host.querySelector('[data-action=reload]'))active.host.querySelector('.re-footer').insertAdjacentHTML('beforeend','<button type="button" data-action="reload">放弃草稿并载入最新行程</button>');}
    finally{busy=false;locked.forEach(e=>e.disabled=false);}
  }
  async function history(){
    if(busy)return;busy=true;message('正在读取历史版本…');
    try{
      const data=await api(endpoint+'/history');if(!state.revision){message('还没有修改记录。');return;}active.history=[...data.versions.filter(v=>v.revision<state.revision),data.baseline];
      active.host.querySelector('.re-history-body').innerHTML=active.history.map(v=>`<div class="re-history-row"><span>${v.revision?'版本 '+v.revision+' · '+esc(new Date(v.updatedAt).toLocaleString('zh-CN')):'最初安排'}</span><button type="button" data-action="preview-history" data-revision="${v.revision}">查看</button></div>`).join('');message('恢复会更新整趟旅行，当前版本仍然保留。');
    }catch(e){message(e.message);}finally{busy=false;}
  }
  async function click(event){
    const button=event.target.closest('button[data-action]');if(!button||!active||busy)return;
    const action=button.dataset.action,article=button.closest('[data-id]'),id=article?.dataset.id,index=active.draft?.s.findIndex(s=>s.id===id);
    if(action==='cancel')return cancel();if(action==='discard')return close();
    if(action==='reload'){if(dirty&&!button.dataset.confirmed){button.dataset.confirmed='true';message('再次点击将放弃未保存的草稿，载入已保存的行程。');return;}dirty=false;location.reload();return;}
    if(action==='save')return save();
    if(action==='history'){
      const toggle=active.host.querySelector('.re-history > button'),panel=active.host.querySelector('.re-history-body');
      if(button===toggle && toggle.getAttribute('aria-expanded')==='true'){
        panel.replaceChildren();toggle.setAttribute('aria-expanded','false');message('');return;
      }
      await history();toggle.setAttribute('aria-expanded',String(!!panel.childElementCount));return;
    }
    if(action==='preview-history'){
      const version=active.history.find(v=>v.revision===Number(button.dataset.revision));active.restore=version;
      const body=active.host.querySelector('.re-history-body');body.innerHTML=`<div class="re-history-summary">${version.days.map(d=>esc(d.d+' '+d.t+'\n'+d.s.map(s=>s.n+(s.bed?'（住宿）':'')).join(' → '))).join('\n\n')}</div><div class="re-footer"><button type="button" data-action="history">返回版本列表</button><button type="button" data-action="restore">恢复这份安排</button></div>`;return;
    }
    if(action==='restore'){
      if(dirty){message('请先保存或取消当前草稿，再恢复历史版本。');return;}
      if(!button.dataset.confirmed){button.dataset.confirmed='true';button.textContent='确认恢复整趟旅行';message('当前版本会保留在历史中，所有访客将看到恢复后的安排。');return;}
      busy=true;button.disabled=true;message('正在恢复…');
      try{await api(endpoint,{method:'POST',data:{baseRevision:state.revision,restoreRevision:active.restore.revision,operationId:crypto.randomUUID()}});location.reload();}catch(e){message(e.message);}finally{busy=false;button.disabled=false;}return;
    }
    if(action==='expand'){const visible=active.expanded.has(id);visible?active.expanded.delete(id):active.expanded.add(id);article.querySelector('.re-fields').hidden=visible;button.setAttribute('aria-expanded',String(!visible));if(!visible)window.TravelMotion?.enter(article.querySelector('.re-fields'),4);return;}
    if(action==='remove'){
      if(active.draft.s.length===1&&!route.dynamic){message('每天至少保留一个地点。');return;}
      if(!article.querySelector('.re-delete-confirm'))article.insertAdjacentHTML('beforeend','<div class="re-delete-confirm">移出当天安排？<button type="button" data-action="confirm-remove">确认移除</button><button type="button" data-action="keep">保留</button></div>');article.querySelector('[data-action=keep]').focus();return;
    }
    if(action==='keep'){article.querySelector('.re-delete-confirm').remove();article.querySelector('[data-action=remove]').focus();return;}
    if(action==='confirm-remove'){active.draft.s.splice(index,1);if(active.draft.s[index]){delete active.draft.s[index].drive;delete active.draft.s[index].driveConfirmed;}}
    else if(action==='up'||action==='down'){
      const to=index+(action==='up'?-1:1);if(to<0||to>=active.draft.s.length)return;
      [active.draft.s[index],active.draft.s[to]]=[active.draft.s[to],active.draft.s[index]];
      for(let i=Math.min(index,to);i<=Math.min(Math.max(index,to)+1,active.draft.s.length-1);i++){delete active.draft.s[i].drive;delete active.draft.s[i].driveConfirmed;}
    }else if(action==='add'){
      if(active.draft.s.length>=60){message('每天最多 60 个地点。');return;}
      const stop={id:'stop-'+crypto.randomUUID(),n:'',x:'',ll:null,stay:30,category:categories[0]?.id||'other'};active.draft.s.push(stop);active.expanded.add(stop.id);
    }else return;
    markDirty();render();if(action==='add')active.host.querySelector('.re-stop:last-child input').focus();message('地点或顺序改变后，请重新确认相关路程。');
  }
  window.TravelRoutes.initialRevision=state?.revision||0;
  document.querySelectorAll('.dayrow').forEach((row,index)=>{
    const bar=document.createElement('div');bar.className='route-edit-launch';bar.hidden=state?.online===true && state.canEdit===false;bar.innerHTML=`<small>${state?.online?'':'当前为已保存的行程 · 联网可编辑'}</small><button type="button" data-edit-day="${index}">编辑当天安排</button>`;
    const host=document.createElement('section');host.className='route-editor';host.hidden=true;host.setAttribute('aria-label',`编辑第 ${index+1} 天`);row.querySelector('.dayhead').after(bar,host);holders.push(host);
    bar.querySelector('button').addEventListener('click',()=>open(index));host.addEventListener('click',click);host.addEventListener('input',input);host.addEventListener('change',input);
  });
  window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
 };
 if(window.travelRouteReady)window.travelRouteReady.then(start);else start();
})();
