/* Private copies are scoped to account, route and ledger; only explicit imports share drafts. */
(() => {
  const core = window.TravelKit;
  if (!core) return;
  const clone = value => JSON.parse(JSON.stringify(value));
  let slug, identity = null, groups = [], group = null, kit = core.blank(), revision = 0;
  let status = 'local', message = '', generation = 0, running = null, pushTimer, started = false;
  const controllers = new Set(), who = () => identity?.id || 'guest';
  const storageKey = (account = who(), target = group?.id || null) => 'travel-kit:v2:' + slug + ':' + account + ':' + (target || 'personal');
  const selectionKey = () => 'travel-kit-selection:v2:' + slug + ':' + who();
  const hasItems = value => ['checklist', 'pack', 'contacts', 'visits'].some(name => core.live(value?.[name]).length);
  function readLocal(account = who(), target = group?.id || null) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(account, target)) || 'null');
      if (saved && core.valid(saved.kit)) return saved;
      const legacy = JSON.parse(localStorage.getItem('travel-kit:v1:' + slug + ':' + account) || 'null');
      if (legacy && (legacy.groupId || null) === target && core.valid(legacy.kit)) return legacy;
    } catch {}
    return null;
  }
  function announce() { window.dispatchEvent(new CustomEvent('travel-kit-change', { detail: api.state })); }
  function setStatus(next, text) { status = next; message = text; announce(); }
  function storeCopy(next, nextRevision = revision) {
    core.validate(next);
    try { localStorage.setItem(storageKey(), JSON.stringify({ kit: next, revision: nextRevision, groupId: group?.id || null })); }
    catch { throw new Error('此设备存储空间不足，修改未能保存，请保留输入并释放空间后重试'); }
    kit = next; revision = nextRevision;
  }
  function invalidate() {
    generation++; clearTimeout(pushTimer); running = null;
    for (const controller of controllers) controller.abort();
    controllers.clear(); return generation;
  }
  async function request(path, { method = 'GET', data } = {}) {
    const controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), method === 'GET' ? 10000 : 20000);
    try {
      const response = await fetch('/api/cloud/' + path, { method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Travel-Request': '1' }, body: data ? JSON.stringify(data) : undefined });
      let value; try { value = await response.json(); } catch {}
      if (!response.ok) throw Object.assign(new Error(value?.error || '同行空间暂时无法同步'), { status: response.status, data: value });
      return value;
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }
  function offlineIdentity() {
    try {
      const value = JSON.parse(localStorage.getItem('travel-last-local-account') || 'null');
      if (typeof value?.id === 'string' && value.id.length <= 100 && typeof value.name === 'string' && value.name.length <= 40) return { id: value.id, name: value.name, offline: true };
    } catch {}
    return null;
  }
  function preferred() {
    try { const value = JSON.parse(localStorage.getItem(selectionKey()) || 'null'); if (value === null || typeof value === 'string') return value; } catch {}
    return null;
  }
  function loadTarget(next) {
    group = next; const saved = readLocal(); kit = saved ? saved.kit : core.blank(); revision = saved?.revision || 0;
  }
  function adopt(next) {
    identity = next; groups = []; const target = preferred();
    loadTarget(target && identity ? { id: target, title: '' } : null); announce(); return target;
  }
  async function connect() {
    const run = invalidate();
    // Re-checking the session must not leave the old verified identity able to upload.
    if(identity)identity={...identity,offline:true};groups=[];
    if (navigator.onLine === false) { adopt(offlineIdentity()); setStatus('offline', '当前离线 · 修改保存在此设备'); return; }
    let target;
    try {
      const me = await request('me'); if (run !== generation) return;
      target = adopt(me.user ? { id: me.user.id, name: me.user.name } : null);
    } catch {
      if (run !== generation) return;
      adopt(offlineIdentity()); setStatus('offline', '暂时连不上账号服务 · 修改保存在此设备'); return;
    }
    if (!identity) { setStatus('local', '未登录 · 内容只保存在此设备'); return; }
    try {
      const value = await request('ledgers'); if (run !== generation) return;
      groups = value.records.filter(record => record.sourceRoute === slug && !record.shared?.closed)
        .map(record => ({ id: record.id, title: record.title, people: record.ledger.people.length })).sort((a, b) => a.id.localeCompare(b.id));
    } catch {
      if (run !== generation) return;
      setStatus('offline', '共享账本暂时无法加载 · 修改保存在此设备'); return;
    }
    const selected = groups.find(item => item.id === target);
    if (!selected) {
      if (target) { setStatus('no-group', '之前的同行组暂不可用 · 本机资料仍保留，请选择同步对象'); return; }
      loadTarget(null); setStatus('local', groups.length ? '个人草稿 · 选择同行组后可共享，已有草稿不会自动上传' : '这趟旅程还没有共享账本 · 内容只保存在此设备'); return;
    }
    loadTarget(selected); await sync();
  }
  function sync() {
    if (running) return running;
    if (!identity || identity.offline || !group || !groups.some(item => item.id === group.id) || navigator.onLine === false) return Promise.resolve();
    const run = generation, account = who(), target = group.id;
    const active = () => run === generation && account === who() && target === group?.id;
    const task = (async () => {
      setStatus('syncing', '正在同步…'); let remote;
      for (let attempt = 0; attempt < 4 && active(); attempt++) {
        try {
          remote ||= await request('ledgers/' + target + '/kit'); if (!active()) return;
          const merged = core.merge(kit, remote.kit); storeCopy(merged, remote.revision);
          if (core.same(merged, remote.kit)) { setStatus('synced', '已与「' + group.title + '」的同行人同步'); return; }
          const saved = await request('ledgers/' + target + '/kit', { method: 'PUT', data: { baseRevision: remote.revision, kit: merged } });
          if (!active()) return;
          storeCopy(core.merge(saved.kit, kit), saved.revision);
          if (!core.same(kit, saved.kit)) { remote = saved; continue; }
          setStatus('synced', '已与「' + group.title + '」的同行人同步'); return;
        } catch (error) {
          if (!active()) return;
          if (error.status === 409 && error.data?.kit) { remote = { revision: error.data.revision, kit: error.data.kit }; continue; }
          if (error.status === 401) { identity = { ...identity, offline: true }; setStatus('offline', '登录已过期 · 本机修改保留，重新登录后同步'); return; }
          if ([403, 404, 410].includes(error.status)) { setStatus('no-group', '这个同行组已不可用 · 本机资料仍保留'); return; }
          setStatus('error', error.message?.includes('存储空间') ? error.message : '同步未完成 · 本机修改保留，稍后重试'); return;
        }
      }
      if (active()) setStatus('offline', '同行人正在频繁修改 · 稍后自动重试');
    })();
    running = task; task.finally(() => { if (running === task) running = null; }); return task;
  }
  function schedule() { clearTimeout(pushTimer); const run = generation; pushTimer = setTimeout(() => { if (run === generation) sync(); }, 1500); }
  function edit(next) {
    try { storeCopy(next); } catch (error) { setStatus('error', error.message); throw error; }
    setStatus(group ? 'pending' : 'local', group ? '修改已保存在此设备，等待同步给当前同行组' : '个人草稿 · 修改已保存在此设备'); schedule();
  }
  function importDraft(account) { const saved = readLocal(account, null); if (saved) edit(core.merge(saved.kit, kit)); }
  const api = {
    async init(options) {
      invalidate(); slug = options.slug;
      if (!/^[a-z0-9-]{1,80}$/.test(slug || '')) throw new Error('Unknown route');
      adopt(offlineIdentity()); announce();
      if (!started) {
        started = true; window.addEventListener('online', connect); window.addEventListener('travel-account-state', connect);
        window.addEventListener('storage', event => { if (event.key === 'travel-last-local-account' || event.key === null) connect(); });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') connect(); });
        setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine !== false) connect(); }, 45000);
      }
      await connect();
    },
    get kit() { return clone(kit); },
    live(name) { return core.live(kit[name]).map(clone); },
    get state() { return { status, message, identity: identity ? { ...identity } : null, group: group ? { ...group } : null,
      groups: groups.map(item => ({ ...item })), guestData: Boolean(identity && hasItems(readLocal('guest', null)?.kit)), personalData: Boolean(identity && group && hasItems(readLocal(who(), null)?.kit)) }; },
    upsert(name, item) { return api.upsertMany(name, [item])[0]; },
    upsertMany(name, items) {
      const next = clone(kit), values = [];
      for (const item of items) {
        const list = next[name], index = list.findIndex(existing => existing.id === item.id);
        const value = { ...item, updatedAt: Math.max(Date.now(), (index >= 0 ? list[index].updatedAt : 0) + 1) }; delete value.deleted;
        if (index >= 0) list[index] = value; else list.push(value); values.push(clone(value));
      }
      edit(next); return values;
    },
    remove(name, id) { const next = clone(kit), item = next[name].find(item => item.id === id); if (!item) return; item.deleted = true; item.updatedAt = Math.max(Date.now(), item.updatedAt + 1); edit(next); },
    newId: () => crypto.randomUUID ? crypto.randomUUID() : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
    chooseGroup(id) {
      const next = id ? groups.find(item => item.id === id) : null;
      if ((id && !next) || (next?.id || null) === (group?.id || null)) return Promise.resolve();
      try { localStorage.setItem(selectionKey(), JSON.stringify(next?.id || null)); }
      catch { throw new Error('无法保存同步对象，请释放此设备的存储空间后重试'); }
      invalidate(); loadTarget(next); setStatus(next ? 'pending' : 'local', next ? '正在加载此同行组的资料' : '个人草稿 · 内容只保存在此设备'); return sync();
    },
    adoptGuest() { if (identity) importDraft('guest'); },
    adoptPersonal() { if (identity && group) importDraft(who()); },
    sync, reconnect: connect,
  };
  window.travelKitStore = api;
})();
