(() => { const start = () => {
/* Travel kit page: checklist, members-only stay notes and the emergency card. Works offline; syncs when it can. */
(() => {
  const routes = window.TRAVEL_KIT_ROUTES || [], store = window.travelKitStore;
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const params = new URLSearchParams(location.search);
  const route = routes.find(item => item.slug === params.get('trip')) || routes[0];
  if (!route || !store) { $('#kit-status').textContent = '同行空间暂时无法打开，请返回行程页重试。'; return; }

  const tabs = ['checklist', 'pack', 'emergency'];
  let tab = tabs.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'checklist', filter = 'open', noticeTimer;
  const finishingChecks=new Map();
  const today = () => { const date=new Date(); return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10); };
  const notice = text => { clearTimeout(noticeTimer); $('#kit-notice').textContent = text; noticeTimer = setTimeout(() => { $('#kit-notice').textContent = ''; }, 6000); };
  const stops = route.days.flatMap((day, dayIndex) => day.s.map((stop, stopIndex) => ({ key: stop.id, label: `${day.d.split(' ')[0]} · ${stop.n}`, bed: Boolean(stop.bed) })));
  const stopLabel = key => key === 'general' ? '整趟旅程' : stops.find(stop => stop.key === key)?.label || '未绑定的旧版站点（请重新选择）';

  $('#kit-title').textContent = route.title;
  $('#kit-back').href = window.TravelCatalog?.href(route)||`/${route.slug}/`;
  document.title = `同行空间 · ${route.title}`;
  if (routes.length > 1) {
    $('#kit-route-label').hidden = false;
    $('#kit-route').innerHTML = routes.map(item => `<option value="${esc(item.slug)}" ${item.slug === route.slug ? 'selected' : ''}>${esc(item.title)}</option>`).join('');
    $('#kit-route').addEventListener('change', event => { location.href = `/kit/?trip=${encodeURIComponent(event.target.value)}`; });
  }
  $('#form-pack [name=stopKey]').innerHTML = `<option value="general">整趟旅程（租车、机票、保险）</option><optgroup label="住宿">${stops.filter(stop => stop.bed).map(stop => `<option value="${stop.key}">${esc(stop.label)}</option>`).join('')}</optgroup><optgroup label="其他停靠点">${stops.filter(stop => !stop.bed).map(stop => `<option value="${stop.key}">${esc(stop.label)}</option>`).join('')}</optgroup>`;
  if (/^(?:d\d{1,2}s\d{1,2}|stop-[a-z0-9-]{1,80})$/.test(params.get('stop') || '') && stops.some(stop => stop.key === params.get('stop'))) $('#form-pack [name=stopKey]').value = params.get('stop');

  function showTab(next, focus) {
    const previous=tab;
    tab = tabs.includes(next) ? next : 'checklist';
    for (const name of tabs) { $('#tab-' + name).hidden = name !== tab; $(`[data-tab="${name}"]`).setAttribute('aria-pressed', String(name === tab)); }
    if (location.hash.slice(1) !== tab) history.replaceState(null, '', `${location.pathname}${location.search}#${tab}`);
    if(previous!==tab)window.TravelMotion?.enter($('#tab-'+tab));
    if (focus) $(`[data-tab="${tab}"]`).focus({ preventScroll: true });
  }

  // ── Status ───────────────────────────────────────────────────────────────
  function renderStatus() {
    const state = store.state, actions = [];
    $('#kit-status').textContent = state.message || '内容保存在此设备';
    $('#kit-status').dataset.state = state.status;
    if (!state.identity) actions.push(`<a class="kit-button" href="/expenses/?trip=${esc(route.slug)}">登录并共享账本，和同行人共用一份 ↗</a>`);
    else if (state.status === 'no-group') actions.push(`<a class="kit-button" href="/expenses/?trip=${esc(route.slug)}">去旅行账本共享这趟旅程 ↗</a>`);
    if (state.groups.length) actions.push(`<label class="kit-inline">同步对象 <select id="kit-group"><option value="" ${!state.group ? 'selected' : ''}>个人草稿（不共享）</option>${state.groups.map(group => `<option value="${esc(group.id)}" ${group.id === state.group?.id ? 'selected' : ''}>${esc(group.title)}（${group.people} 人）</option>`).join('')}</select></label>`);
    if (state.guestData) actions.push('<button type="button" class="kit-button" data-adopt>把登录前写在本机的内容并入</button>');
    if (state.personalData) actions.push('<button type="button" class="kit-button" data-adopt-personal>把个人草稿复制到当前同行组</button>');
    if (state.identity && state.group && ['error','offline'].includes(state.status)) actions.push('<button type="button" class="kit-button" data-sync>重试同步</button>');
    const actionsHost=$('#kit-sync-actions');
    if(window.TravelMotion)window.TravelMotion.patchMarkup(actionsHost,actions.join(''));else actionsHost.innerHTML=actions.join('');
  }

  // ── Checklist ────────────────────────────────────────────────────────────
  function renderChecklist() {
    const all = store.live('checklist'), open = all.filter(item => !item.done);
    $('.kit-filters').hidden=!all.length && filter==='open';
    if(window.TravelMotion)window.TravelMotion.animateNumber($('#count-checklist'),open.length,v=>v?String(Math.round(v)):'');
    else $('#count-checklist').textContent = open.length ? String(open.length) : '';
    $('#kit-owners').innerHTML = [...new Set(all.map(item => item.owner).filter(Boolean))].map(owner => `<option value="${esc(owner)}">`).join('');
    const shown = all.filter(item => filter === 'all' || (filter === 'open' ? !item.done || finishingChecks.has(item.id) : item.kind === filter));
    const row = item => {
      const overdue = !item.done && item.due && item.due < today();
      return `<li data-row-key="kit-${esc(item.id)}" class="kit-item${item.done ? ' is-done' : ''}"><label><input type="checkbox" data-check="${esc(item.id)}" ${item.done ? 'checked' : ''}><svg class="kit-checkmark" viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>${esc(item.text)}</span></label><p>${item.owner ? esc(item.owner) : '未分配'}${item.due ? ` · <span class="${overdue ? 'is-overdue' : ''}">${overdue ? '已过期 ' : '截止 '}${esc(item.due.slice(5).replace('-', '/'))}</span>` : ''}</p><div class="kit-row-actions"><button type="button" data-edit="checklist" data-id="${esc(item.id)}">修改</button><button type="button" data-delete="checklist" data-id="${esc(item.id)}">删除</button></div></li>`;
    };
    const tasks = shown.filter(item => item.kind === 'task').sort((a, b) => Number(a.done && !finishingChecks.has(a.id)) - Number(b.done && !finishingChecks.has(b.id)) || (a.due || '9999').localeCompare(b.due || '9999') || a.text.localeCompare(b.text, 'zh'));
    const items = shown.filter(item => item.kind === 'item').sort((a, b) => Number(a.done && !finishingChecks.has(a.id)) - Number(b.done && !finishingChecks.has(b.id)) || (a.owner || '~').localeCompare(b.owner || '~', 'zh') || a.text.localeCompare(b.text, 'zh'));
    const markup = (tasks.length ? `<h2>任务 <small>${tasks.filter(item => !item.done).length} 项未完成</small></h2><ul class="kit-list">${tasks.map(row).join('')}</ul>` : '') + (items.length ? `<h2>物品 <small>${items.filter(item => !item.done).length} 样未备好</small></h2><ul class="kit-list">${items.map(row).join('')}</ul>` : '')
      || (all.length ? (filter==='open' ? '<p class="kit-empty">清单已全部完成。</p>' : '<p class="kit-empty">这个分类下还没有条目。</p>') : `<div class="kit-empty"><p>清单还是空的。</p>${route.prep?.length ? `<button type="button" class="kit-button" data-seed>载入这条路线的建议清单（${route.prep.length} 项）</button>` : ''}</div>`);
    const list=$('#list-checklist');
    if(window.TravelMotion) window.TravelMotion.flipList(list.querySelectorAll('[data-row-key]'),()=>window.TravelMotion.patchMarkup(list,markup));
    else list.innerHTML=markup;
  }

  // ── Pack ─────────────────────────────────────────────────────────────────
  function renderPack() {
    const notes = store.live('pack');
    $('#count-pack').textContent = notes.length ? `${notes.length}` : '';
    const order = ['general', ...stops.map(stop => stop.key)], groups = new Map();
    for (const note of notes) { if (!groups.has(note.stopKey)) groups.set(note.stopKey, []); groups.get(note.stopKey).push(note); }
    $('#list-pack').innerHTML = [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([key, list]) => `<h2>${esc(stopLabel(key))}</h2><ul class="kit-cards">${list.sort((a, b) => a.title.localeCompare(b.title, 'zh')).map(note => `<li><b>${esc(note.title)}</b><p class="kit-pre">${esc(note.body)}</p><div class="kit-row-actions"><button type="button" data-copy="${esc(note.id)}">复制</button><button type="button" data-edit="pack" data-id="${esc(note.id)}">修改</button><button type="button" data-delete="pack" data-id="${esc(note.id)}">删除</button></div></li>`).join('')}</ul>`).join('')
      || '<p class="kit-empty">还没有内容。建议先把每晚住宿的入住方式和确认码补上，它们会显示在行程页对应的住宿下面。</p>';
  }

  // ── Emergency ────────────────────────────────────────────────────────────
  const phoneLike = value => /^\+?[\d\s()-]{3,24}$/.test(value.trim());
  function renderEmergency() {
    $('#list-emergency').innerHTML = (route.emergency || []).map(item => `<li><b>${esc(item.label)}</b><p>${item.tel ? `<a class="kit-tel" href="tel:${esc(item.tel)}">${esc(item.value)}</a>` : item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noreferrer">${esc(item.value)} ↗</a>` : esc(item.value)}</p></li>`).join('') || '<li><p>这条路线没有登记公开的紧急电话。</p></li>';
    $('#list-contacts').innerHTML = store.live('contacts').sort((a, b) => a.label.localeCompare(b.label, 'zh')).map(item => `<li><b>${esc(item.label)}</b><p>${phoneLike(item.value) ? `<a class="kit-tel" href="tel:${esc(item.value.replace(/[^\d+]/g, ''))}">${esc(item.value)}</a>` : esc(item.value)}</p><div class="kit-row-actions"><button type="button" data-edit="contacts" data-id="${esc(item.id)}">修改</button><button type="button" data-delete="contacts" data-id="${esc(item.id)}">删除</button></div></li>`).join('') || '<li><p class="kit-empty">还没有联系人。建议加上：旅行保险 24 小时热线与保单号、租车公司道路救援、每晚住宿的前台电话。</p></li>';
  }
  let formScope = null;
  const lastCollections=new Map();
  const render = () => {
    const state = store.state, scope = (state.identity?.id || 'guest') + ':' + (state.group?.id || 'personal');
    // Never allow a form opened for one account/group to be submitted into another.
    if (formScope !== null && formScope !== scope) for (const name of ['checklist', 'pack', 'contacts']) resetForm(name);
    if(formScope!==scope){
      lastCollections.clear();finishingChecks.forEach(clearTimeout);finishingChecks.clear();
    }
    formScope = scope;
    renderStatus();
    for(const [collection,draw] of [['checklist',renderChecklist],['pack',renderPack],['contacts',renderEmergency]]) {
      const snapshot=JSON.stringify(store.live(collection));
      if(lastCollections.get(collection)===snapshot)continue;
      lastCollections.set(collection,snapshot);draw();
    }
  };

  // ── Forms ────────────────────────────────────────────────────────────────
  const fields = { checklist: ['text', 'kind', 'owner', 'due'], pack: ['stopKey', 'title', 'body'], contacts: ['label', 'value'] };
  function resetForm(name) {
    const form = $('#form-' + name), keep = name === 'pack' ? form.elements.stopKey.value : null;
    form.reset(); form.elements.itemId.value = ''; if (keep) form.elements.stopKey.value = keep;
    if(name==='checklist'){
      form.elements.kind.value=filter==='item'?'item':'task';
      const details=form.querySelector('.kit-assignment');if(details)details.open=false;
    }
    form.querySelector('[data-cancel]').hidden = true;
    form.querySelector('[type=submit]').textContent = { checklist: '加入清单', pack: '保存到行程包', contacts: '保存联系人' }[name];
  }
  for (const name of Object.keys(fields)) {
    const form = $('#form-' + name);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const existing = form.elements.itemId.value ? store.live(name).find(item => item.id === form.elements.itemId.value) : null;
      const item = existing ? { ...existing } : { id: store.newId(), ...(name === 'checklist' ? { done: false } : {}) };
      for (const field of fields[name]) item[field] = form.elements[field].value.trim();
      delete item.updatedAt;
      try { store.upsert(name, item); resetForm(name); window.TravelMotion?.completed(form.querySelector('[type=submit]')); notice(existing ? '已保存修改' : '已保存'); }
      catch (error) { notice(error.message); }
    });
    form.querySelector('[data-cancel]').addEventListener('click', () => resetForm(name));
  }

  document.addEventListener('click', async event => {
    const target = event.target.closest('button'); if (!target) return;
    try {
      if (target.dataset.tab) showTab(target.dataset.tab, true);
      else if (target.dataset.filter) { if(filter===target.dataset.filter)return;filter = target.dataset.filter; const form=$('#form-checklist');if(!form.elements.itemId.value&&!form.elements.text.value && ['task','item'].includes(filter))form.elements.kind.value=filter; document.querySelectorAll('[data-filter]').forEach(button => button.setAttribute('aria-pressed', String(button === target))); if(window.TravelMotion)window.TravelMotion.swapPanel($('#list-checklist'),renderChecklist);else renderChecklist(); }
      else if (target.dataset.edit) {
        const name = target.dataset.edit, item = store.live(name).find(entry => entry.id === target.dataset.id), form = $('#form-' + name); if (!item) return;
        form.elements.itemId.value = item.id; for (const field of fields[name]) form.elements[field].value = item[field];
        const details=form.querySelector('.kit-assignment');if(details)details.open=!!(item.owner||item.due);
        form.querySelector('[data-cancel]').hidden = false; form.querySelector('[type=submit]').textContent = '保存修改';
        form.scrollIntoView({ block: 'start' }); form.querySelector('input:not([type=hidden]),select,textarea').focus({ preventScroll: true });
      }
      else if (target.dataset.delete) {
        const active=target.closest('li').querySelector('.kit-delete-confirm');
        document.querySelectorAll('.kit-delete-confirm').forEach(panel => panel.remove());
        if(active)return;
        const panel = document.createElement('div');
        panel.className = 'kit-delete-confirm'; panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', '确认删除');
        panel.innerHTML = `<p>${store.state.group ? '删除这项？同一账本的同行人也会同步删除。' : '删除这项？'}</p><div class="kit-row-actions"><button type="button" data-delete-cancel>取消</button><button type="button" data-confirm-delete="${esc(target.dataset.delete)}" data-id="${esc(target.dataset.id)}">确认删除</button></div>`;
        target.closest('.kit-row-actions').after(panel);
        panel.querySelector('[data-delete-cancel]').focus({preventScroll:true});
      }
      else if (target.hasAttribute('data-delete-cancel')) {
        const panel = target.closest('.kit-delete-confirm'), trigger = panel.closest('li').querySelector('[data-delete]');
        panel.remove(); trigger?.focus({preventScroll:true});
      }
      else if (target.dataset.confirmDelete) {
        const name=target.dataset.confirmDelete,id=target.dataset.id,scope=formScope;
        const item=store.live(name).find(entry=>entry.id===id);
        const commit=()=>{
          if(!item || scope!==formScope)return;
          store.remove(name,id);notice('已删除');
          const tombstone=store.kit[name].find(entry=>entry.id===id);
          window.TravelMotion?.showUndoToast('已删除',()=>{
            const latest=store.kit[name].find(entry=>entry.id===id);
            if(scope===formScope && latest?.deleted && latest.updatedAt===tombstone?.updatedAt){
              try{store.upsert(name,item);notice('已恢复');}catch(error){notice(error.message);}
            }
          });
        };
        if(window.TravelMotion)await window.TravelMotion.removeItem(target.closest('li'),commit);else commit();
        document.querySelector('.kit-tabs [aria-pressed=true]')?.focus({preventScroll:true});
      }
      else if (target.dataset.copy) {
        const note=store.live('pack').find(entry=>entry.id===target.dataset.copy);
        if(!note)return;
        await navigator.clipboard.writeText(`${note.title}\n${note.body}`);
        if(target.isConnected){target.dataset.copied='true';setTimeout(()=>delete target.dataset.copied,1000);notice('已复制');}
      }
      else if (target.hasAttribute('data-seed')) { store.upsertMany('checklist', route.prep.map(entry => ({ id: store.newId(), text: entry.text, kind: entry.kind, owner: '', due: entry.due || '', done: false }))); notice('已载入建议清单，可以逐项分配负责人'); }
      else if (target.hasAttribute('data-adopt')) { if (await window.TravelMotion.ask(target,store.state.group ? '将登录前的资料复制给当前同行组的所有成员，确定吗？' : '将登录前的资料复制到当前账号的个人草稿，确定吗？')) { store.adoptGuest(); notice('已复制，原草稿仍保留'); } }
      else if (target.hasAttribute('data-adopt-personal')) { if (await window.TravelMotion.ask(target,'将个人草稿复制给当前同行组的所有成员，确定吗？')) { store.adoptPersonal(); notice('已复制，个人草稿仍保留'); } }
      else if (target.hasAttribute('data-sync')) { await store.reconnect(); }
    } catch (error) { notice(error.message || '操作未完成，请重试'); }
  });
  document.addEventListener('change', async event => {
    if (event.target.dataset.check) {
      const item = store.live('checklist').find(entry => entry.id === event.target.dataset.check); if (!item) return;
      clearTimeout(finishingChecks.get(item.id));finishingChecks.delete(item.id);
      if(filter==='open' && event.target.checked && window.TravelMotion && !window.TravelMotion.prefersReducedMotion()){
        const scope=formScope;
        finishingChecks.set(item.id,setTimeout(()=>{
          finishingChecks.delete(item.id);
          if(scope!==formScope)return;
          const checks=[...document.querySelectorAll('#list-checklist [data-check]')], index=checks.findIndex(box=>box.dataset.check===item.id);
          const moveFocus=checks[index]?.closest('li').contains(document.activeElement);
          const adjacent=checks[index+1]?.dataset.check||checks[index-1]?.dataset.check;
          renderChecklist();
          if(moveFocus)($(`[data-check="${adjacent}"]`)||$('[data-filter="open"]')).focus({preventScroll:true});
        },270));
      }
      try {
        const checked=event.target.checked, scope=formScope;
        const saved=store.upsert('checklist',{...item,done:checked});
        if(checked && filter==='open')window.TravelMotion?.showUndoToast('已完成「'+([...item.text].length>20?[...item.text].slice(0,20).join('')+'…':item.text)+'」',()=>{
          const latest=scope===formScope && store.live('checklist').find(entry=>entry.id===item.id);
          if(!latest?.done||latest.updatedAt!==saved.updatedAt)return;
          clearTimeout(finishingChecks.get(item.id));finishingChecks.delete(item.id);
          try{store.upsert('checklist',{...latest,done:false});}catch(error){notice(error.message);}
        });
      }
      catch (error) {clearTimeout(finishingChecks.get(item.id));finishingChecks.delete(item.id);event.target.checked=item.done;notice(error.message);}
    } else if (event.target.id === 'kit-group') {
      const dirty = ['checklist', 'pack', 'contacts'].some(name => [...$('#form-' + name).elements].some(field => ['text','title','body','label','value','owner','itemId'].includes(field.name) && field.value));
      const nextGroup=event.target.value,scope=formScope;
      if(dirty) {
        event.target.value=store.state.group?.id||'';
        if(!await window.TravelMotion.ask(event.target,'切换后将清空当前未保存的输入。已保存资料保留在原处。','确认切换') || scope!==formScope)return;
      }
      try { store.chooseGroup(nextGroup).catch(error => notice(error.message)); } catch (error) { notice(error.message); renderStatus(); }
    }
  });
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));
  window.addEventListener('travel-kit-change', render);

  showTab(tab);
  render();
  store.init({ slug: route.slug }).catch(() => { $('#kit-status').textContent = '同行空间暂时无法连接账号，内容保存在此设备。'; });
})();

}; if(window.travelRouteReady)window.travelRouteReady.then(start);else start(); })();
