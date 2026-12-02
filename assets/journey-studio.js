(() => {
 'use strict';
 const $=s=>document.querySelector(s),root=$('#studio'),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let actor=null,current=null,busy=false,map=null,config=null,statusTimer,epoch=0,experience=null,matching=false,matchingTask=null;
 const mode=location.pathname.replace(/^\/guest(?=\/|$)/,'').split('/')[1],params=new URLSearchParams(location.search),draftKey=()=>`travel-ai-brief:${actor.id}`;
 const notify=(text,sticky=false)=>{clearTimeout(statusTimer);$('#studio-status').textContent=text;if(text&&!sticky)statusTimer=setTimeout(()=>$('#studio-status').textContent='',8000);};
 async function api(path,data,signal=AbortSignal.timeout(90000)){const r=await fetch('/api/cloud/'+path,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:data?{'Content-Type':'application/json','X-Travel-Request':'1'}:{},...(data?{body:JSON.stringify(data)}:{}),signal});let value;try{value=await r.json();}catch{throw new Error('服务暂时无法响应，草稿仍保留。');}if(!r.ok)throw Object.assign(new Error(value.error||'操作暂未完成'),{status:r.status});return value;}
 const progress=['描述想法','确认框架','每日安排'];
 const steps=n=>`<div class="steps" aria-label="创建进度">${progress.map((x,i)=>`${i?'<i></i>':''}<span class="${i===n?'active':''}" ${i===n?'aria-current="step"':''}>0${i+1} ${x}</span>`).join('')}</div>`;
 function intro(title,subtitle){return `<div class="intro"><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>`;}
 function clearMap(){experience?.destroy();experience=null;root.classList.remove('journey-experience');if(map){map.remove();map=null;}}
 async function run(fn,loading='正在保存…'){
  if(busy)return;
  const ticket=epoch;
  busy=true;matching=false;closeLookup();
  root.setAttribute('aria-busy','true');notify(loading,true);
  const controls=[...root.querySelectorAll('input:not(:disabled),textarea:not(:disabled),select:not(:disabled),button:not(:disabled)')].filter(el=>!el.matches('[data-view-day],[data-mobile-view],[data-fit-map],[data-focus-stop]'));
  controls.forEach(el=>el.disabled=true);
  try{
   await matchingTask;
   if(ticket!==epoch)return;
   await fn();if(ticket===epoch)notify('');
  }catch(e){
   if(ticket!==epoch)return;
   notify(e.message,true);
   if(current?.id){
    // Generation can save the brief or outline before a provider failure. Keep
    // an open editor and its original revision until the owner chooses to reload.
    const before=current;
    try{
     const latest=await api('journeys/'+before.id);
     if(ticket!==epoch)return;
     if(root.querySelector('#brief-form') || e.status!==409 && !root.querySelector('[data-edit-form],[data-revise-form]') && latest.stage!=='saved' && latest.revision!==before.revision){
      current=latest;renderCurrent();
     }else if(latest.revision!==before.revision || e.status===409){
      const reload=document.createElement('button');reload.type='button';reload.textContent='载入已保存版本';
      reload.onclick=async()=>{
       if(!await window.TravelMotion.ask(reload,'载入后会离开当前编辑，使用已保存的行程。','载入已保存版本'))return;
       location.reload();
      };
      $('#studio-status').append(' ',reload);
     }
    }catch{if(ticket===epoch && root.querySelector('#brief-form'))renderCurrent();}
   }
  }finally{
   if(ticket===epoch){busy=false;root.removeAttribute('aria-busy');controls.forEach(el=>el.disabled=false);}
  }
 }
 let mutationRetry=null;
 async function mutate(action,fields={}){
  const ticket=epoch,key=JSON.stringify([current.id,current.revision,action,fields]);
  if(mutationRetry?.key!==key)mutationRetry={key,id:crypto.randomUUID()};
  try{
   const value=await api('journeys/'+current.id+'/'+action,{baseRevision:current.revision,operationId:mutationRetry.id,...fields});
   if(ticket===epoch){current=value;mutationRetry=null;}
   return value;
  }catch(error){
   if(ticket===epoch && error.status)mutationRetry=null;
   throw error;
  }
 }
 function statedDuration(text){
  // Infer one explicit duration only. A date, day number or range is ambiguous.
  const numbers=['','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四'];
  const mentions=[...text.matchAll(/([0-9一二两三四五六七八九十]+)\s*(天|日游)/g)];
  if(mentions.length!==1)return null;
  const match=mentions[0],prefix=text.slice(0,match.index);
  if(/(?:第|[-–—~～至到或、]|[0-9一二两三四五六七八九十]\s*到)\s*$/.test(prefix) || /[年月]$/.test(prefix))return null;
  const value=Number(match[1]) || numbers.indexOf(match[1].replace('两','二'));
  return value>=1 && value<=14?value:null;
 }
 function renderBrief(){
  clearMap();let draft={};try{draft=JSON.parse(localStorage.getItem(draftKey())||'{}');}catch{}
  root.innerHTML=intro('下一趟，想去哪里？','写下目的地、天数和偏好，先看旅行框架。')+steps(0)+`<div class="creation-grid brief-workspace"><section class="panel"><form id="brief-form"><label class="brief-label" for="brief-prompt">描述你心里的这趟旅行</label><textarea id="brief-prompt" name="prompt" required maxlength="3000" placeholder="例如：明年 5 月去日本，两个人，从上海出发。喜欢摄影和咖啡，不想每天换酒店，希望留一些随意走走的时间。">${esc(draft.prompt||'')}</textarea><div class="examples" ${draft.prompt?'hidden':''}><button type="button" data-example="京都 5 天慢旅行，两个人，喜欢摄影、老街和咖啡，公共交通，不想每天换酒店。">☕ 京都慢旅行</button><button type="button" data-example="云南 7 天，两个人，从昆明出发，想去大理和丽江，公共交通，节奏轻松，喜欢自然和当地美食。">⛰ 云南看山</button><button type="button" data-example="带父母去成都玩 3 天，希望少走路，体验川菜和茶馆，不安排太满。">🍵 和家人去成都</button></div><div class="fields brief-fields"><div class="form-field"><label for="brief-days">旅行天数</label><input id="brief-days" type="number" name="dayCount" min="1" max="14" required aria-describedby="days-help" value="${Number(draft.dayCount)||5}"><small id="days-help">1–14 天，可直接修改</small></div><div class="form-field"><label for="brief-start">出发日期 <span class="optional">选填</span></label><input id="brief-start" type="date" name="start" aria-describedby="date-help" value="${esc(draft.start||'')}"><small id="date-help">日期未定可留空</small></div></div><div class="privacy-note">生成时将旅行需求发送给 DeepSeek。请勿填写证件、订单号或入住密码。</div><div class="actions"><button class="primary" type="submit" ${config?.available===false?'disabled':''}>生成旅行框架 <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button></div><p class="privacy-note">默认私人 · 只有你能看到，发布由你决定</p>${config&&!config.available?`<p class="preview-mode">${esc(config.reason)}。旅行想法会保存在此设备，可稍后回来生成。</p>`:''}</form></section></div>`;
  const form=$('#brief-form'),prompt=form.elements.prompt,days=form.elements.dayCount;
  let manualDays=draft.manualDays===true || (draft.manualDays===undefined && Boolean(draft.dayCount));
  let request=null;
  window.TravelDatePicker?.enhance(form);
  form.addEventListener('input',event=>{
   if(event.target===days)manualDays=true;
   if(event.target===prompt){
    form.querySelector('.examples').hidden=!!prompt.value.trim();
    const inferred=statedDuration(prompt.value);
    if(!manualDays)days.value=inferred||5;
   }
   request=null;
   try{localStorage.setItem(draftKey(),JSON.stringify({...Object.fromEntries(new FormData(form)),manualDays}));}catch{}
  });
  form.onsubmit=e=>{
   e.preventDefault();
   const fields=Object.fromEntries(new FormData(form));fields.dayCount=Number(fields.dayCount);
   request||=crypto.randomUUID();
   run(async()=>{
    current=await api('journeys',{...fields,operationId:request});
    history.replaceState(null,'','/create/?id='+current.id);
    await mutate('outline');renderCurrent();
   },'正在生成旅行框架…');
  };
 }
 function briefContext(){
  const brief=current.brief;
  return `<details class="brief-context"><summary>查看原始需求与补充</summary><div class="brief-context-body"><strong>你的旅行需求</strong><p>${esc(brief.prompt)}</p><small>${brief.dayCount} 天 · ${brief.start?esc(brief.start)+' 出发':'日期待定'}</small>${(brief.followUps||[]).map(item=>`<div class="brief-follow-up">${item.questions.length?`<strong>当时的追问</strong><ol>${item.questions.map(q=>`<li>${esc(q)}</li>`).join('')}</ol>`:''}<strong>${item.questions.length?'你的回答':'你的补充'}</strong><p>${esc(item.answer)}</p></div>`).join('')}</div></details>`;
 }
 function renderOutline(){
  clearMap();const plan=current.outline;
  if(!plan||current.stage==='questions'){
   root.innerHTML=intro('补充旅行需求','需求已经私下保存。补充下面的信息后，AI 会继续整理旅行框架。')+steps(0)+briefContext()+`<section class="panel"><h2>${plan?.questions?.length?'需要你确认':'继续生成框架'}</h2>${plan?.questions?.length?`<ol class="clarification-questions">${plan.questions.map(q=>`<li>${esc(q)}</li>`).join('')}</ol><label class="brief-label" for="more-prompt">回答上面的问题</label><textarea id="more-prompt" maxlength="3000" placeholder="按问题顺序回答即可，原始旅行需求会一直保留。"></textarea>`:'<p>需求与补充已经保存。点击继续，会使用上面的完整信息重新生成框架。</p>'}<div class="actions"><button class="primary" data-outline>继续生成框架</button><a class="micro-link" href="/journeys/">稍后再继续</a></div></section>`;return;
  }
  root.innerHTML=intro('确认旅行框架','看看城市顺序、每天的节奏和住宿区域。你可以直接修改，或告诉 AI 想调整什么。')+steps(1)+briefContext()+`<section class="panel"><form id="outline-form"><label class="brief-label" for="outline-title">旅程名称</label><input id="outline-title" value="${esc(plan.title)}" maxlength="100" required><div class="outline-list">${plan.days.map((d,i)=>`<div class="outline-day" data-day="${i}"><span class="day-number">${String(i+1).padStart(2,'0')}</span><label>城市<input name="city" value="${esc(d.city)}" required maxlength="100"></label><label>当天主题<input name="theme" value="${esc(d.theme)}" required maxlength="160"></label><label>住宿区域建议<input name="stayArea" value="${esc(d.stayArea)}" required maxlength="120"></label></div>`).join('')}</div>${plan.assumptions.length?`<div class="assumptions"><strong>这版方案的考虑</strong><ul>${plan.assumptions.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:''}<div class="actions"><button type="submit" class="primary">确认框架，生成每日安排 ↗</button><a class="micro-link" href="/journeys/">已存为私人草稿 · 稍后继续</a></div><p class="privacy-note">AI 将建议地点和游玩顺序；具体位置、开放时间与交通需核实。</p></form><div class="feedback"><label>想换个安排？<input id="outline-feedback" maxlength="1000" placeholder="例如：第一座城市多留一天，最后一天不要安排景点"></label><button data-feedback>请 AI 重新规划</button></div></section>`;
  $('#outline-form').onsubmit=e=>{e.preventDefault();const next={...plan,title:$('#outline-title').value,days:[...document.querySelectorAll('.outline-day')].map(row=>Object.fromEntries([...row.querySelectorAll('input')].map(input=>[input.name,input.value])))};run(async()=>{await mutate('generate',{outline:next});renderCurrent();setTimeout(matchAll,0);},'正在把确认的框架展开成每日安排…');};
 }
 const badge=s=>s.stage!=='saved'?'<span class="badge draft">私人草稿</span>':s.visibility==='public'?'<span class="badge public">已公开</span>':`<span class="badge">${s._route?'私人 · 创建者与管理者可见':'仅自己可见'}</span>`;
 function dateLabel(s){if(s._route)return `${s.dateRange} · ${s.days.length} 天`;return s.start?`${s.start} 出发 · ${s.dayCount||s.days.length} 天`:`日期待定 · ${s.dayCount||s.days.length} 天`;}
 const itemLink=s=>s._route?(s.dynamic?'/trip/?trip='+encodeURIComponent(s.slug):'/'+encodeURIComponent(s.slug)+'/'):s.stage==='saved'?'/journey/?id='+s.id:'/create/?id='+s.id;
 function cards(items){return items.map(s=>`<article class="journey-card"><div class="card-art"><span>YOUR JOURNEY</span></div><div class="card-copy">${badge(s)}<h2>${esc(s.title)}</h2><p>${esc(dateLabel(s))}</p><p>${esc(s.summary||'从一个想法开始，慢慢把旅行安排好。')}</p>${s._route?`<button class="route-visibility-action" data-route-visibility="${esc(s.slug)}" data-visibility="${s.visibility==='private'?'public':'private'}">${s.visibility==='private'?'设为公开':'设为私人'}</button>`:''}<a href="${itemLink(s)}">${s.stage==='saved'?'打开行程':'继续完善草稿'} <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></a></div></article>`).join('');}
 async function renderLibrary(){
  if(mode==='discover'){location.replace('/#shared');return;}
  clearMap();let managedError=false;
  const [data,managed]=await Promise.all([api('journeys'),api('routes?scope=managed').catch(()=>{managedError=true;return {routes:[]};})]);
  const items=[...data.journeys,...managed.routes.filter(t=>!t.archived).map(t=>({...t,_route:true,stage:'saved'}))];
  root.innerHTML=`<div class="library-top">${intro('我的行程','你创建或有权管理的旅行，都在这里。是否公开，由你决定。')}<a class="link-button primary" href="/create/">＋ AI 创建行程</a></div>`+(items.length?`<div class="library-grid">${cards(items)}</div>`:'<section class="panel empty"><div class="symbol" aria-hidden="true">↗</div><h2>下一趟旅行，从一个想法开始。</h2><p>说说想去哪里，AI 帮你理出路线。生成的行程默认只有你能看见。</p><a class="link-button primary" href="/create/">开始创建行程</a></section>')+(managedError?'<p class="owner-note">部分行程暂未载入，请稍后刷新。</p>':'');
 }
 function renderJourney(){
  clearMap();root.classList.add('journey-experience');const s=current;document.title=s.title+' · Travel Routes';
  root.innerHTML=window.TravelJourneyExperience.markup(s,{badge,dateLabel,steps,matching});
  experience=window.TravelJourneyExperience.mount(root,s,{fetchWeather:day=>api('journeys/'+s.id+'/weather?day='+day)});
  if(s.dayProposal){experience.showDay(s.dayProposal.day);const box=$(`[data-day-card="${s.dayProposal.day}"] .day-editor`);box.innerHTML=`<div class="proposal"><h3>AI 建议 · 尚未应用</h3><ol>${s.dayProposal.value.stops.map(x=>`<li><strong>${esc(x.name)}</strong><br>${esc(x.note)}</li>`).join('')}</ol><button class="primary" data-apply-day>确认替换这一天</button><p class="privacy-note">确认后重新匹配当天地点${s.visibility==='public'?'，公开版本需另行更新':''}。</p></div>`;}
 }
 function matchAll(){
  if(matching||matchingTask||!current?.owned)return;
  matching=true;const ticket=epoch,journeyId=current.id;
  const pending=current.days.flatMap((d,day)=>d.stops.filter(s=>!s.place).map(s=>({day,stopId:s.id})));
  experience?.updateMatching(current,true);
  matchingTask=(async()=>{
   for(const fields of pending){
    if(!matching||epoch!==ticket||current?.id!==journeyId)break;
    try{await mutate('enrich',fields);if(epoch!==ticket)break;experience?.updateMatching(current,true,fields);}
    catch(e){if(epoch!==ticket)break;if(e.status!==429){notify(e.status===409?'另一页面更新了行程，刷新后可继续匹配。':'地点匹配暂时中断，已匹配的位置会保留，可稍后继续。',true);break;}await new Promise(r=>setTimeout(r,1100));try{await mutate('enrich',fields);if(epoch===ticket && current?.id===journeyId)experience?.updateMatching(current,true,fields);}catch{notify('地点匹配暂不可用，稍后可继续。',true);break;}}
    if(matching && epoch===ticket)await new Promise(r=>setTimeout(r,1100));
   }
  })().finally(()=>{matching=false;matchingTask=null;if(epoch===ticket&&current?.id===journeyId)experience?.updateMatching(current,false);});
 }
 function renderCurrent(){if(current.stage==='brief'||current.stage==='outline'||current.stage==='questions')renderOutline();else renderJourney();}
 function editDay(index){const day=current.days[index],box=$(`[data-day-card="${index}"] .day-editor`);box.innerHTML=`<form class="manual-day" data-edit-form="${index}"><label>当天主题<input name="theme" value="${esc(day.theme)}" maxlength="160" required></label>${day.stops.map((s,i)=>`<div class="manual-stop" data-stop-index="${i}"><label>地点名称<input name="name" value="${esc(s.name)}" maxlength="160" required></label><label>地图搜索关键词<input name="query" value="${esc(s.query)}" maxlength="250" required></label><label>安排说明<textarea name="note" maxlength="1000">${esc(s.note)}</textarea></label><input type="hidden" name="category" value="${esc(s.category)}"><label>所在城市<input name="city" value="${esc(s.city||day.city)}" required maxlength="100"></label></div>`).join('')}<div class="actions"><button type="submit" class="primary">保存当天修改</button><button type="button" data-close-editor="${index}">取消</button></div></form>`;box.querySelector('input').focus();box.querySelector('form').onsubmit=e=>{e.preventDefault();const form=e.target,stops=[...form.querySelectorAll('.manual-stop')].map(el=>Object.fromEntries([...el.querySelectorAll('input,textarea')].map(x=>[x.name,x.value])));run(async()=>{await mutate('edit-day',{day:index,theme:form.elements.theme.value,stops});renderCurrent();setTimeout(matchAll,0);},'正在保存当天安排…');};}
 let lookup=null;
 function closeLookup(){
  if(!lookup)return;
  lookup.controller.abort();lookup.box.replaceChildren();
  lookup.button.setAttribute('aria-expanded','false');
  lookup=null;
 }
 async function lookupPlace(button){
  const wasOpen=lookup?.button===button;
  closeLookup();
  if(wasOpen)return;
  const box=button.closest('[data-stop]').querySelector('.candidate-list');
  const controller=new AbortController(),request={button,box,controller};
  lookup=request;matching=false;
  const stopId=button.dataset.locate,day=Number(button.dataset.day);
  button.setAttribute('aria-expanded','true');
  box.setAttribute('role','status');box.textContent='正在查找地点…';
  let timer;
  try{
   await matchingTask;
   if(lookup!==request || !box.isConnected)return;
   timer=setTimeout(()=>controller.abort(),20000);
   const result=await api('journeys/'+current.id+'/locate',{baseRevision:current.revision,operationId:crypto.randomUUID(),stopId,day},controller.signal);
   if(lookup!==request || !box.isConnected)return;
   box.innerHTML=result.items.length?`<p>选择与行程相符的地点</p>${result.items.map(x=>`<button data-place="${esc(x.id)}" data-stop-id="${esc(stopId)}" data-day="${day}">${esc(x.label)}<small>${esc(x.description)} · ${x.lat.toFixed(4)}, ${x.lon.toFixed(4)}</small></button>`).join('')}`:'<p>没有找到匹配地点，可打开地图搜索。</p>';
   window.TravelMotion?.enter(box,4);
  }catch(error){
   if(lookup!==request || !box.isConnected)return;
   box.textContent=controller.signal.aborted?'查找超时。':error.message;
   const retry=document.createElement('button');retry.type='button';retry.textContent='重新查找';
   retry.onclick=()=>{closeLookup();lookupPlace(button);};box.append(' ',retry);
  }finally{clearTimeout(timer);}
 }
 root.addEventListener('input',event=>{
  const editor=event.target.closest('.day-editor form');
  if(editor)editor.dataset.dirty='true';
 });
 document.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  if(b.matches('[data-view-day]') && lookup?.box.closest('[data-day-card]')?.hidden)closeLookup();
  const draft=root.querySelector('.day-editor form[data-dirty]');
  if(draft && b.matches('[data-save],[data-publish],[data-private],[data-place],[data-apply-day]')){
   experience?.showDay(Number(draft.closest('[data-day-card]').dataset.dayCard));
   notify('先保存或取消当天编辑，再继续。');
   draft.querySelector('input,textarea')?.focus();return;
  }
  if(b.dataset.example){$('#brief-prompt').value=b.dataset.example;$('#brief-prompt').dispatchEvent(new Event('input',{bubbles:true}));$('#brief-prompt').focus();}
  if(b.hasAttribute('data-outline')){const answer=$('#more-prompt')?.value.trim();if(current.stage==='questions'&&!answer){notify('先回答上面的追问，原始需求会保留');return;}run(async()=>{await mutate('outline',answer?{answer}:{});renderCurrent();},'正在结合原始需求与补充整理框架…');}
  if(b.hasAttribute('data-feedback')){const feedback=$('#outline-feedback').value.trim();if(!feedback){notify('先写下你想调整的地方');return;}run(async()=>{await mutate('outline',{feedback});renderCurrent();},'正在根据你的想法调整框架…');}
  if(b.hasAttribute('data-match-all')){closeLookup();matchAll();}
  if(b.hasAttribute('data-stop-matching')){matching=false;notify('正在暂停，已匹配的位置会保留。');}
  if(b.hasAttribute('data-save'))run(async()=>{await mutate('save');try{localStorage.removeItem(draftKey());}catch{}history.replaceState(null,'','/journey/?id='+current.id);renderCurrent();},'正在保存你的私人行程…');
  if(b.hasAttribute('data-publish')){$('[data-cancel-publish]').textContent=current.visibility==='public'?'取消更新':'继续保持私人';$('#publish-description').textContent=`即将发布「${current.title}」，共 ${current.days.length} 天。`;$('#publish-dialog').showModal();}
  if(b.hasAttribute('data-cancel-publish'))$('#publish-dialog').close();
  if(b.hasAttribute('data-confirm-publish')){$('#publish-dialog').close();run(async()=>{await mutate('publish',{confirm:true});renderCurrent();},'正在发布确认后的行程…');}
  if(b.hasAttribute('data-private')){
    const target=current;
    window.TravelMotion.ask(b,'收回后，访客和其他用户将无法打开公开链接。','确认改为私人').then(ok=>{
      if(ok && current===target)run(async()=>{await mutate('private');renderCurrent();},'正在收回公开访问权限…');
    });
  }
  if(b.hasAttribute('data-copy-link')){if(!navigator.clipboard){notify('请复制地址栏中的公开链接。');return;}navigator.clipboard.writeText(location.origin+'/journey/?id='+current.id).then(()=>{b.dataset.copied='true';notify('公开链接已复制。');}).catch(()=>notify('复制失败，请复制浏览器地址。'));}
  if(b.dataset.closeEditor!==undefined || b.dataset.editDay!==undefined || b.dataset.reviseDay!==undefined){
   const open=root.querySelector('.day-editor form');
   if(open){
    if(open.dataset.dirty && !(await window.TravelMotion.ask(b,'放弃这次填写的内容？','放弃修改')))return;
    if(!open.isConnected || busy)return;
    const owner=open.closest('[data-day-card]');
    const action=open.matches('[data-edit-form]')?'edit-day':'revise-day';
    const trigger=owner.querySelector('[data-'+action+']');
    trigger.setAttribute('aria-expanded','false');
    open.remove();
    if(b===trigger || b.hasAttribute('data-close-editor')){trigger.focus({preventScroll:true});return;}
   }
  }
  if(b.dataset.editDay!==undefined)run(async()=>{
   editDay(Number(b.dataset.editDay));b.setAttribute('aria-expanded','true');
   window.TravelMotion?.enter(b.closest('article').querySelector('.day-editor'),4);
  },'正在打开当天编辑…');
  if(b.dataset.reviseDay!==undefined)run(async()=>{const di=Number(b.dataset.reviseDay),box=$(`[data-day-card="${di}"] .day-editor`);box.innerHTML=`<form data-revise-form><label class="brief-label">只调整第 ${di+1} 天</label><textarea name="instruction" required maxlength="1000" placeholder="例如：减少步行，保留最想去的景点，下午加一间咖啡馆。"></textarea><div class="actions"><button type="submit" class="primary">生成当天修改建议</button><button type="button" data-close-editor="${di}">取消</button></div></form>`;b.setAttribute('aria-expanded','true');box.querySelector('textarea').focus();window.TravelMotion?.enter(box,4);box.querySelector('form').onsubmit=event=>{event.preventDefault();run(async()=>{await mutate('revise-day',{day:di,instruction:event.target.elements.instruction.value});renderCurrent();},'正在生成当天建议，其他日期保持不变…');};},'正在打开 AI 调整…');
  if(b.hasAttribute('data-apply-day'))run(async()=>{await mutate('apply-day');renderCurrent();setTimeout(matchAll,0);},'正在应用已确认的当天修改…');
  if(b.dataset.locate)lookupPlace(b);
  if(b.dataset.place)run(async()=>{await mutate('place',{day:Number(b.dataset.day),stopId:b.dataset.stopId,placeId:b.dataset.place});renderCurrent();},'正在保存你确认的地点…');
 });
 async function init(){if(mode==='discover'){location.replace('/#shared');return;}try{const me=await api('me');if(!me.user&&!me.guest){location.replace('/login/?next='+encodeURIComponent(location.pathname+location.search));return;}actor=me.user||{role:'guest'};if(actor.role==='admin')document.querySelectorAll('[data-travel-admin]').forEach(el=>el.hidden=false);document.querySelector(`[data-nav="${mode==='journey'?'journeys':mode}"]`)?.setAttribute('aria-current','page');if(mode==='create'&&!params.get('id'))config=await api('journeys/status').catch(()=>null);if(mode==='create'||mode==='journey'){const id=params.get('id');if(id){current=await api('journeys/'+encodeURIComponent(id));renderCurrent();}else if(mode==='create')renderBrief();else throw new Error('请从“我的行程”选择一趟旅行');}else await renderLibrary();}catch(e){root.innerHTML=`<section class="panel empty"><div class="symbol">↗</div><h2>暂时无法打开</h2><p>${esc(e.message)}</p><a class="link-button primary" href="/journeys/">回到我的行程</a></section>`;}}
 window.addEventListener('beforeunload',event=>{if(root.querySelector('.day-editor form[data-dirty]')){event.preventDefault();event.returnValue='';}});
 window.addEventListener('pagehide',()=>{epoch++;matching=false;closeLookup();root.replaceChildren();clearMap();});
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
 // Do not keep a revoked public journey visible across focus changes or long-lived tabs.
 window.addEventListener('travel-visibility-changed',()=>{if(mode==='journeys')renderLibrary().catch(e=>notify(e.message,true));});
 let checking=false;
 async function revalidate(){
  if(checking||document.hidden||busy||!current||current.owned)return;
  const before=current,ticket=epoch;checking=true;
  try{
   const next=await api('journeys/'+before.id);
   if(ticket!==epoch || before!==current)return;
   if(next.revision!==before.revision){
    current=next;
    const displayed=trip=>[trip.owned,trip.title,trip.start,trip.summary,trip.travelMode,trip.days];
    if(JSON.stringify(displayed(next))!==JSON.stringify(displayed(before)))renderCurrent();
   }
  }catch(e){
   if(ticket!==epoch || before!==current)return;
   clearMap();
   if(![401,403,404].includes(e.status)){
    root.innerHTML='<section class="panel empty"><h2>暂时无法验证行程访问权限</h2><button type="button" class="primary" data-retry-access>重新连接</button></section>';
    root.querySelector('[data-retry-access]').onclick=()=>location.reload();
    current=null;return;
   }
   root.innerHTML='<section class="panel empty"><h2>这趟行程已不再公开</h2><a href="/#shared">返回公开行程</a></section>';current=null;}finally{checking=false;}}
 document.addEventListener('visibilitychange',revalidate);setInterval(revalidate,30000);init();
})();
