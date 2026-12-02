(() => {
  const $=s=>document.querySelector(s),editor=$('#catalog-editor'),toggle=$('#edit-trips'),status=$('#catalog-status');
  if(!editor)return;
  const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  let state=null,editing=false,busy=false,operationId=null,operationKey=null;
  const href=trip=>window.TravelCatalog.href(trip);
  const message=text=>{status.textContent=text;};
  async function api(path,data){
    const r=await fetch('/api/cloud/'+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Travel-Request':'1'},body:JSON.stringify(data),signal:AbortSignal.timeout(20000)});
    const value=await r.json();if(!r.ok)throw Object.assign(new Error(value.error||'未能保存，请重试'),{status:r.status});return value;
  }
  const ordered=routes=>[...routes].sort((a,b)=>{const stamp=t=>{const [m,d]=t.days[0].d.split(/\D/).map(Number);return Date.UTC(t.year,m-1,d);};return stamp(a)-stamp(b)||a.slug.localeCompare(b.slug);});
  function renderCards(){
    if(!state&&!window.travelPublicJourneys)return;
    const routes=ordered((state?.routes||[]).filter(t=>!t.archived&&(editing?t.canManage:t.visibility!=='private')));
    const shared=editing?[]:(window.travelPublicJourneys?.items||[]);const count=routes.length+shared.length;
    $('#route-count').textContent=count+' 段行程';$('.nav-count').textContent=count;
    $('.collection-title h2').textContent=editing?'管理行程':'公开行程';$('.collection-description').hidden=!editing;$('.collection-description').textContent=editing?'管理你有权编辑的行程，随时决定公开或私人。':'浏览大家公开的路线，找到下一趟旅行的灵感。';
    const routeCards=routes.map((t,i)=>`<div class="destination-entry"><article class="destination-card${editing?' is-editing':''}" data-trip="${esc(t.slug)}">
      <a class="destination-photo${t.destination?.image?'':' without-photo'}" href="${href(t)}" aria-label="打开${esc(t.title)}">${t.destination?.image?`<img src="${esc(t.destination.image)}" alt="${esc(t.destination.imageAlt||t.title)}" ${i?'loading="lazy"':''} width="2200" height="1092">`:'<span class="journey-placeholder" aria-hidden="true">↗</span>'}<span class="photo-label">${esc(t.destination?.english||'JOURNEY')}</span></a>
      <div class="destination-copy"><span class="catalog-kind">路线 · 实时同步</span><span class="route-visibility-badge${t.visibility==='private'?' is-private':''}">${t.visibility==='private'?'私人 · 创建者与管理者可见':'公开 · 访客可见'}</span><p class="eyebrow">${esc(t.dateRange)}</p><h2>${esc(t.title)}</h2><p>${esc(t.summary||'下一段故事，从这里开始。')}</p>
      <div class="destination-facts"><span><b>${t.days.length}</b><small>天</small></span><span><b>${t.days.reduce((n,d)=>n+d.s.length,0)}</b><small>停靠点</small></span><span><b class="transport-value">${esc(t.totalDistance)}</b><small>${t.travelMode==='transit'?'交通':'预计路程'}</small></span></div>${t.routeLine?`<p class="route-line">${esc(t.routeLine)}</p>`:''}
      <div class="destination-actions"><a class="primary-link" href="${href(t)}">${editing?'编辑每日安排':'查看每日安排'} <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></a>${editing?`<button class="route-visibility-action" data-route-visibility="${esc(t.slug)}" data-visibility="${t.visibility==='private'?'public':'private'}">${t.visibility==='private'?'设为公开':'设为私人'}</button><button class="catalog-remove" data-archive="${esc(t.slug)}">移除旅程</button>`:`<a href="${href(t)}#view=map">打开地图</a><a href="${href(t)}#panel=places">沿途风景与地点</a>`}</div><div class="catalog-confirm" hidden></div></div></article>
      ${t.slug==='iceland'?'<details class="photo-credit"><summary aria-label="查看冰岛封面署名">ⓘ 照片署名</summary><p>Vestrahorn · 摄影 <a href="https://unsplash.com/photos/Z5uRo6YVEPs" target="_blank" rel="noreferrer">Andrew H / Unsplash</a></p></details>':t.slug==='brussels'?'<details class="photo-credit"><summary aria-label="查看布鲁塞尔封面署名">ⓘ 照片署名</summary><p>Grand-Place · 摄影 Celuici / Wikimedia Commons · <a href="/assets/photo-credits.html">CC BY-SA 4.0 · 来源与许可</a></p></details>':t.slug==='faroe'?'<details class="photo-credit"><summary aria-label="查看法罗封面署名">ⓘ 照片署名</summary><p>Kallur灯塔 · 摄影 Ekrem Canli / Wikimedia Commons · <a href="/assets/photo-credits.html#faroe">CC BY-SA 4.0 · 来源与许可</a></p></details>':t.slug==='paris'?'<details class="photo-credit"><summary aria-label="查看巴黎封面署名">ⓘ 照片署名</summary><p>塞纳河与埃菲尔铁塔 · 摄影 Udit Kapoor / Wikimedia Commons · <a href="/assets/photo-credits.html">CC BY-SA 4.0 · 来源与许可</a></p></details>':''}</div>`).join('');
    const sharedCards=shared.map(t=>`<div class="destination-entry"><article class="destination-card" data-journey="${esc(t.id)}"><a class="destination-photo without-photo" href="/journey/?id=${encodeURIComponent(t.id)}" aria-label="打开${esc(t.title)}"><span class="journey-placeholder" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></span><span class="photo-label">${esc(t.destination||'JOURNEY')}</span></a><div class="destination-copy"><span class="catalog-kind">AI 行程 · 公开快照</span><span class="route-visibility-badge">公开 · 访客可见</span><p class="eyebrow">${t.start?esc(t.start)+' 出发':'日期待定'} · ${Number(t.dayCount)||0} 天</p><h2>${esc(t.title)}</h2><p>${esc(t.summary||'下一段故事，从这里开始。')}</p><div class="destination-actions"><a class="primary-link" href="/journey/?id=${encodeURIComponent(t.id)}">查看每日安排 <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></a></div></div></article></div>`).join('');
    $('.destination-grid').innerHTML=routeCards+sharedCards||'<div class="catalog-empty"><h3>下一趟，去哪里？</h3><p>还没有公开行程，从自己的旅行开始吧。</p><a href="/create/">创建行程</a></div>';
    const archived=(state?.routes||[]).filter(t=>t.archived),box=$('#catalog-archive');box.hidden=!editing||!archived.length;
    box.innerHTML=`<details><summary>已移除的旅程 <span>${archived.length}</span></summary>${archived.map(t=>`<div class="archived-trip"><div><strong>${esc(t.title)}</strong><small>${esc(t.dateRange)}</small></div><button class="catalog-button" data-restore="${esc(t.slug)}">恢复</button></div>`).join('')}</details>`;
  }
  function controls(){
    editor.innerHTML='<div class="catalog-toolbar"><div><span class="catalog-mode">编辑模式</span><p>这里显示你可以管理的公开与私人行程。新建行程默认私人。</p></div><button class="catalog-button catalog-primary" data-add>＋ 新增旅程</button></div><div id="catalog-form"></div>';
    toggle.innerHTML='<span aria-hidden="true">✓</span> 完成编辑';toggle.setAttribute('aria-expanded','true');editor.hidden=false;editing=true;renderCards();
  }
  function login(){
    editor.hidden=false;toggle.setAttribute('aria-expanded','true');
    editor.innerHTML='<form class="catalog-login"><div><h3>登录后编辑旅程</h3><p>使用管理账号，新增或移除网站上的旅程。</p></div><label>账号<input name="name" autocomplete="username" autocapitalize="none" required maxlength="40"></label><label>密码<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label><button class="catalog-button catalog-primary" type="submit">登录并编辑</button><button class="catalog-button" type="button" data-close>取消</button></form>';
    editor.querySelector('input').focus();
  }
  function close(){editing=false;editor.hidden=true;editor.replaceChildren();toggle.innerHTML='管理行程';toggle.setAttribute('aria-expanded','false');message('');renderCards();toggle.focus();}
  function requestClose(){
    const form=$('#catalog-create');
    if(form&&[...form.elements].some(el=>el.dataset.dirty)){message('新增旅程还未保存。');if(!form.querySelector('[data-discard]'))form.querySelector('.catalog-form-actions').insertAdjacentHTML('beforeend','<button class="catalog-button" type="button" data-discard>放弃新增</button>');return;}
    close();
  }
  async function open(){
    if(busy)return;if(!editor.hidden){requestClose();return;}
    busy=true;toggle.disabled=true;message('正在载入最新旅程…');
    try{state=await window.TravelCatalog.load({required:true});message('');if(state.canEdit)controls();else login();}
    catch(e){message(e.message);}finally{busy=false;toggle.disabled=false;}
  }
  function createForm(){
    if($('#catalog-create')){$('#catalog-create input').focus();return;}
    const currentZone=Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Shanghai';
    const zoneNames={'Asia/Shanghai':'中国 · 北京时间','Asia/Tokyo':'日本 · 东京','Asia/Bangkok':'泰国 · 曼谷','Europe/Paris':'法国 · 巴黎','Europe/Brussels':'比利时 · 布鲁塞尔','Europe/London':'英国 · 伦敦','Atlantic/Reykjavik':'冰岛 · 雷克雅未克','America/New_York':'美国 · 纽约','America/Los_Angeles':'美国 · 洛杉矶','Australia/Sydney':'澳大利亚 · 悉尼','Pacific/Auckland':'新西兰 · 奥克兰','UTC':'协调世界时 UTC'};
    const zones=[...new Set([currentZone,...Object.keys(zoneNames)])];
    $('#catalog-form').innerHTML=`<form id="catalog-create"><div class="catalog-form-title"><h3>计划一趟新旅行</h3><p>先定名称和日期，再逐日添加想去的地方。</p></div><label class="catalog-wide">旅程名称<input name="title" maxlength="100" required placeholder="例如：京都五日慢游"></label><label>出发日期<input name="start" type="date" required></label><label>结束日期<input name="end" type="date" required></label><label>主要交通<select name="travelMode"><option value="driving">自驾</option><option value="transit">公共交通</option><option value="walking">步行</option></select></label><label>当地时间<select name="timezone">${zones.map(z=>`<option value="${esc(z)}">${esc(zoneNames[z]||'当前设备时区')}</option>`).join('')}</select></label><label class="catalog-wide">一句话介绍 <span>选填</span><textarea name="summary" maxlength="300" rows="2" placeholder="这次想去哪里，怎样度过？"></textarea></label><div class="catalog-form-actions catalog-wide"><p>新行程默认私人；创建后可在“我的行程”管理，确认公开后才会出现在首页。</p><button type="button" class="catalog-button" data-cancel-create>取消</button><button type="submit" class="catalog-button catalog-primary">创建旅程</button></div></form>`;
    const form=$('#catalog-create'),start=form.elements.start,end=form.elements.end;
    let autoEnd='';
    const updateRange=()=>{
      if(!/^\d{4}-\d{2}-\d{2}$/.test(start.value) || !start.checkValidity()){end.removeAttribute('min');end.removeAttribute('max');return;}
      const last=new Date(start.value+'T12:00:00Z');
      if(!Number.isFinite(last.getTime()))return;
      last.setUTCDate(last.getUTCDate()+59);
      end.min=start.value;end.max=[last.toISOString().slice(0,10),start.value.slice(0,4)+'-12-31'].sort()[0];
      if(!end.value || end.value===autoEnd){end.value=start.value;autoEnd=start.value;}
      end.setCustomValidity(end.value<end.min || end.value>end.max?'结束日期需在出发后 60 天内，且与出发日期同年。':'');
    };
    start.addEventListener('change',updateRange);
    end.addEventListener('input',()=>{autoEnd='';});
    form.elements.title.focus();operationId=null;
  }
  async function mutate(data){
    const key=JSON.stringify(data);if(key!==operationKey){operationId=null;operationKey=key;}
    operationId||=crypto.randomUUID();
    const next=await api('routes',{...data,baseRevision:state.revision,operationId});state=next;operationId=null;renderCards();return next;
  }
  async function run(action){
    if(busy)return;busy=true;const locked=[...document.querySelectorAll('#routes button:enabled,#catalog-editor input:enabled,#catalog-editor select:enabled,#catalog-editor textarea:enabled')];locked.forEach(b=>b.disabled=true);
    try{await action();}
    catch(e){message(e.message);if(e.status===409&&!$('#catalog-reload'))status.insertAdjacentHTML('beforeend',' <button id="catalog-reload" class="catalog-button" type="button">载入最新列表</button>');}
    finally{busy=false;locked.forEach(b=>b.disabled=false);}
  }
  toggle.addEventListener('click',open);$('[data-manage-trips]')?.addEventListener('click',e=>{e.preventDefault();open();window.TravelMotion?.safeScrollIntoView($('#routes'),{block:'start'});});
  editor.addEventListener('input',e=>{e.target.dataset.dirty='true';operationId=null;});
  editor.addEventListener('submit',e=>{
    e.preventDefault();const form=e.target,fields=Object.fromEntries(new FormData(form));run(async()=>{
      if(form.matches('.catalog-login')){
        message('正在登录…');await api('login',fields);form.elements.password.value='';state=await window.TravelCatalog.load({required:true});
        if(!state.canEdit){message('此账号只有查看权限，请使用管理账号。');return;}controls();message('');
      }else{
        message('正在创建旅程…');const next=await mutate({action:'create',trip:fields});$('#catalog-form').replaceChildren();message('旅程已创建，可以开始添加每日安排。');
        const link=document.createElement('a');link.className='catalog-button catalog-primary';link.href=href(state.routes.find(t=>t.slug===next.createdSlug));link.textContent='安排这趟旅程 →';status.append(' ',link);link.focus();
      }
    });
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||busy)return;
    if(b.hasAttribute('data-add'))createForm();
    if(b.hasAttribute('data-close'))requestClose();
    if(b.hasAttribute('data-cancel-create')){if($('#catalog-create [data-dirty]')){message('新增旅程还未保存。');if(!$('#catalog-create [data-discard]'))b.insertAdjacentHTML('afterend','<button type="button" class="catalog-button" data-discard>放弃新增</button>');}else $('#catalog-form').replaceChildren();}
    if(b.hasAttribute('data-discard')){$('#catalog-form').replaceChildren();message('');editor.querySelector('[data-add]').focus();}
    if(b.dataset.archive){const t=state.routes.find(t=>t.slug===b.dataset.archive),box=b.closest('article').querySelector('.catalog-confirm');box.hidden=false;box.innerHTML=`<p>从首页移除「${esc(t.title)}」？<small>行程内容、账本和同行资料会保留，之后可以恢复。</small></p><div><button class="catalog-button" data-keep>保留</button><button class="catalog-button catalog-danger" data-confirm-archive="${esc(t.slug)}">确认移除</button></div>`;box.querySelector('[data-keep]').focus();}
    if(b.hasAttribute('data-keep')){const card=b.closest('article');card.querySelector('.catalog-confirm').hidden=true;card.querySelector('[data-archive]').focus();}
    if(b.dataset.confirmArchive)run(async()=>{await mutate({action:'archive',slug:b.dataset.confirmArchive});message('已从首页移除，可在下方“已移除的旅程”中恢复。');toggle.focus();});
    if(b.dataset.restore)run(async()=>{await mutate({action:'restore',slug:b.dataset.restore});message('旅程已恢复到首页。');toggle.focus();});
    if(b.id==='catalog-reload')run(async()=>{state=await window.TravelCatalog.load({required:true});operationId=null;renderCards();message('已更新列表，你填写的内容仍保留，请重新保存。');});
  });
  async function refresh(){try{state=await window.TravelCatalog.load({required:true});renderCards();message('');}catch(e){if(!editing){state=null;if(window.travelPublicJourneys)renderCards();else $('.destination-grid').innerHTML='<p>暂时无法读取行程，请联网后刷新重试。</p>';}message(e.message);}}
  window.addEventListener('travel-visibility-changed',refresh);
  window.addEventListener('travel-public-journeys',renderCards);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!editing)refresh();});
  window.travelCatalogReady.then(data=>{if(state)return;state=data;renderCards();if(!data)message('部分行程暂时未能加载，请刷新重试。');});
})();
