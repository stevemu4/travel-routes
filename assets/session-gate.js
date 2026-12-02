(() => {
  const root = document.documentElement, nativeFetch = window.fetch.bind(window);
  let checking, leaving = false, generation = 0, retryPanel, retryFocus;
  const lock = () => root.setAttribute('data-session-pending', '');
  const returnPath = () => location.pathname + location.search + location.hash;
  function leave() {
    lock(); if (leaving) return; leaving = true;
    location.replace('/login/?next=' + encodeURIComponent(returnPath()));
  }
  let offlineEditor=false;
  const drafts=new Set();
  document.addEventListener('input',e=>{
    if(e.target.matches?.('input:not([type=search]),textarea,select,[contenteditable]') &&
       e.target.closest('form,.route-editor,.re-body,[contenteditable]'))drafts.add(e.target);
  });
  const forgetFields=scope=>{for(const field of drafts)if(!field.isConnected || scope.contains(field))drafts.delete(field);};
  function finishEditing(event){
    forgetFields(event.target);
    if(offlineEditor)queueMicrotask(()=>{
      if(window.document&&offlineEditor&&navigator.onLine===false&&!preserveEditor())lockOfflineView();
    });
  }
  document.addEventListener('reset',finishEditing,true);
  document.addEventListener('close',finishEditing,true);
  function preserveEditor() {
    if(!window.TravelSession?.user || document.hidden || leaving)return false;
    const active=node=>node.isConnected&&!node.closest('[hidden],dialog:not([open])');
    const changedDialog=Array.from(document.querySelectorAll('dialog[open] form')).some(form=>active(form)&&form.hasTravelDraft?.());
    const changedField=Array.from(drafts).some(field=>active(field)&&!field.form?.hasTravelDraft);
    if(!changedDialog&&!changedField)return false;
    offlineEditor=true;root.dataset.offlineEditor='';
    const status=document.querySelector('.site-account-bar [role=status]');
    if(status)status.textContent='当前离线，已保留本页输入；联网后验证账号。';
    return true;
  }
  function suspend() {
    generation++;
    checking = null;
    offlineEditor = false;
    delete root.dataset.offlineEditor;
    lock();
  }
  function lockOfflineView(){
    suspend();
    root.setAttribute('data-session-retry','');
    if(!document.hidden)showConnectionError();
  }
  function showConnectionError() {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', () => { if (root.hasAttribute('data-session-retry')) showConnectionError(); }, {once:true});
      return;
    }
    if (!retryPanel) {
      retryPanel = document.createElement('dialog');
      retryPanel.setAttribute('aria-labelledby','session-retry-message');
      retryPanel.addEventListener('cancel', event => event.preventDefault());
      retryPanel.className = 'session-retry';
      const text = document.createElement('p');
      text.id = 'session-retry-message'; text.setAttribute('role','status');
      text.textContent = '暂时无法验证账号，请检查网络后重试。';
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = '重试'; button.onclick = verify;
      retryPanel.append(text, button); document.body.append(retryPanel);
    }
    retryPanel.querySelector('p').textContent = navigator.onLine===false
      ? '当前离线，联网后会自动回到这里。' : '暂时无法验证账号，请检查网络后重试。';
    const button = retryPanel.querySelector('button');
    button.disabled = false; button.textContent = '重试';
    if (!retryFocus) retryFocus = document.activeElement;
    if (!retryPanel.open) retryPanel.showModal?.();
    button.focus({preventScroll:true});
  }
  window.addEventListener('online',()=>{offlineEditor=false;delete root.dataset.offlineEditor;verify();});
  async function verify() {
    if(offlineEditor && navigator.onLine===false && !document.hidden){
      if(!preserveEditor())lockOfflineView();
      return;
    }
    if (checking || leaving) return checking;
    const wasVisible=!root.hasAttribute('data-session-pending');
    const ticket = generation;
    if (!window.TravelSession || !wasVisible) lock();
    if (retryPanel && root.hasAttribute('data-session-retry')) {
      const button = retryPanel.querySelector('button');
      button.disabled = true; button.textContent = '正在连接…';
    }
    checking = (async () => {
      try {
        const path=location.pathname.replace(/^\/guest(?=\/|$)/,'')||'/',match=path.match(/^\/(iceland|brussels|paris|faroe)(?:\/|\.html?$|$)/);
        const route=match?.[1]||(/^\/(trip|kit|expenses|memos)(?:\/|\/index\.html)?$/.test(path)?new URLSearchParams(location.search).get('trip'):null);
        const response = await nativeFetch('/api/cloud/me'+(route?'?trip='+encodeURIComponent(route):''), {credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(8000)});
        if (ticket !== generation || leaving) return;
        if(route&&(response.status===404||response.status===403)){lock();location.replace(window.TRAVEL_GUEST?'/guest/?unavailable=1':'/journeys/?unavailable=1');return;}
        if (response.status === 401 || response.status === 403) return leave();
        if (!response.ok) throw new Error('session service unavailable');
        const value = await response.json();
        if (ticket !== generation || leaving) return;
        if ((!value?.user?.id && !value?.guest) || (route&&!value?.access?.allowed)) return leave();
        if(Boolean(window.TRAVEL_GUEST)!==Boolean(value.guest)){lock();location.reload();return;}
        if(value.guest&&/^\/journey(?:\/|\/index\.html)?$/.test(path)){
          const id=new URLSearchParams(location.search).get('id');
          const access=await nativeFetch('/api/cloud/journeys/'+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});
          if(ticket !== generation || leaving)return;
          if(access.status>=500)throw new Error('journey access unavailable');
          if(!access.ok){lock();location.replace('/guest/?unavailable=1');return;}
        }
        if(window.TravelSession?.user && value.user?.id!==window.TravelSession.user.id){lock();location.reload();return;}
        const reconnectStatus=document.querySelector('.site-account-bar [role=status]');if(reconnectStatus)reconnectStatus.textContent='';
        window.TravelSession=value;
        root.removeAttribute('data-session-pending');
        root.removeAttribute('data-session-retry');
        if (retryPanel?.open) retryPanel.close();
        if (retryFocus?.isConnected) retryFocus.focus?.({preventScroll:true});
        retryFocus = null;
        window.dispatchEvent(new CustomEvent('travel-session-verified', {detail:value}));
        const label = document.querySelector('[data-site-account]');
        if (label && !value.guest) label.textContent = value.user.name;
      } catch {
        if (ticket !== generation || leaving) return;
        if (wasVisible && navigator.onLine===false && preserveEditor()) root.removeAttribute('data-session-pending');
        else {
          lock();
          root.setAttribute('data-session-retry','');
          showConnectionError();
        }
      }
      finally { if (ticket === generation) checking = null; }
    })();
    return checking;
  }
  window.fetch = async (...args) => {
    const response = await nativeFetch(...args);
    const input = args[0], url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.origin);
    if (url.origin === location.origin) {
      if (response.status === 401 && url.pathname.startsWith('/api/') && !/\/(login|register|recover)\/?$/.test(url.pathname)) leave();
      if (response.ok && /\/api\/cloud\/logout\/?$/.test(url.pathname)) {
        try { localStorage.setItem('travel-session-changed', String(Date.now())); } catch {}
        leave();
      }
    }
    return response;
  };
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div'); bar.className = 'site-account-bar';
    const guest = Boolean(window.TRAVEL_GUEST);
    const account = document.createElement(guest ? 'a' : 'summary');
    account.dataset.siteAccount = '';
    account.textContent = guest ? '登录账号' : '旅行账号';
    account.title = guest ? '登录后继续查看这趟行程' : '账号选项';
    if (guest) account.href='/login/?next='+encodeURIComponent(returnPath().replace(/^\/guest(?=\/|$)/,'')||'/');
    const logout = document.createElement('button'); logout.type = 'button'; logout.textContent = guest ? '退出访客' : '退出登录';
    const status = document.createElement('span'); status.setAttribute('role','status');
    logout.onclick = async () => {
      logout.disabled = true; status.textContent = '正在退出…';
      try {
        const response = await fetch(window.TRAVEL_GUEST?'/api/cloud/guest':'/api/cloud/logout', {method:'POST', credentials:'same-origin', cache:'no-store', headers:{'Content-Type':'application/json','X-Travel-Request':'1'}, body:JSON.stringify(window.TRAVEL_GUEST?{exit:true}:{}), signal:AbortSignal.timeout(10000)});
        if (!response.ok) throw new Error();
        if(window.TRAVEL_GUEST)leave();
      } catch { status.textContent = '退出失败，请重试'; logout.disabled = false; }
    };
    if(window.TRAVEL_GUEST){const badge=document.createElement('a');badge.href='/guest/';badge.title='返回公共行程';badge.className='guest-mode-label';badge.textContent='访客模式 · 只读';bar.append(badge);}
    if (guest) bar.append(account, logout);
    else {
      const menu = document.createElement('details'); menu.className='site-account-menu';
      const options = document.createElement('div');
      const manage = document.createElement('a');
      manage.href = '/expenses/#travel-account'; manage.textContent = '账号与同步';
      manage.addEventListener('click', event => {
        const open = document.getElementById('account-open');
        if (open && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
          event.preventDefault(); menu.open = false; open.click();
        }
      });
      options.append(manage, logout); menu.append(account, options);bar.append(menu);
      document.addEventListener('click', event => { if(menu.open && !menu.contains(event.target))menu.open=false; });
      menu.addEventListener('keydown', event => { if(event.key==='Escape'){menu.open=false;account.focus();} });
    }
    bar.append(status); document.body.prepend(bar);
    if(window.TRAVEL_GUEST){
      const lead=document.querySelector('.home-lead');if(lead)lead.textContent='浏览公共行程、每日路线和沿途景点。';
      const home=document.querySelector('.home-intro h1');if(home)home.textContent='查看公共旅行行程';
    }
    if(checking)checking.then(()=>{if(window.TravelSession?.user&&!window.TRAVEL_GUEST)account.textContent=window.TravelSession.user.name;});
    else if(window.TravelSession?.user&&!window.TRAVEL_GUEST)account.textContent=window.TravelSession.user.name;
    else if(!window.TravelSession)verify();
  });
  verify();
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', event=>{if(event.persisted||!window.TravelSession)verify();});
  window.addEventListener('offline',()=>{
    if(leaving || preserveEditor())return;
    lockOfflineView();
  });
  window.addEventListener('storage', event => { if (event.key === 'travel-session-changed') leave(); });
  document.addEventListener('visibilitychange', () => { if(document.hidden)suspend();else verify(); });
  setInterval(() => { if (!document.hidden) verify(); }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js?v=8', {updateViaCache:'none'}).catch(() => {});
})();

// Lightweight feedback for full-page navigation, shared by member and guest pages.
(() => {
  const root = document.documentElement;
  let notice, message, timer, initial = true;
  function labelFor(url) {
    const path = url.pathname.replace(/^\/guest(?=\/|$)/, '') || '/';
    if (/^\/faroe\/guide(?:\/|$)/.test(path)) return '完整攻略';
    const route = path.split('/')[1];
    return ({faroe:'法罗群岛行程',iceland:'冰岛行程',brussels:'布鲁塞尔行程',paris:'巴黎行程',journey:'行程详情',trip:'行程详情',journeys:'我的行程',discover:'公开行程',create:'AI 行程规划',expenses:'旅行账本',kit:'行前清单',memos:'旅行备忘',login:'登录页面',admin:'管理后台',assets:'图片来源'})[route] || '旅行站';
  }
  function hide() {
    clearTimeout(timer);
    if (notice) { notice.hidden = true; message.textContent = ''; }
  }
  function show(label) {
    if (!document.body) return;
    if (!notice) {
      notice = document.createElement('div'); notice.className = 'travel-navigation-feedback'; notice.hidden = true;
      notice.setAttribute('role','status'); notice.setAttribute('aria-live','polite'); notice.setAttribute('aria-atomic','true');
      const spinner = document.createElement('span'); spinner.className = 'travel-navigation-spinner'; spinner.setAttribute('aria-hidden','true');
      message = document.createElement('span'); message.className = 'travel-navigation-message';
      notice.append(spinner,message); document.body.append(notice);
    }
    message.textContent = '正在打开' + label + '…'; notice.hidden = false;
    clearTimeout(timer);
    // Cancelled or failed navigation must not leave a permanent spinner behind.
    timer = setTimeout(hide, 15000);
  }
  function initialState() {
    if (!initial) return;
    if (root.hasAttribute('data-session-pending')) show(labelFor(new URL(location.href)));
    else { initial = false; hide(); }
  }
  const observer = new MutationObserver(() => {
    if (!root.hasAttribute('data-session-pending')) { initial = false; hide(); observer.disconnect(); }
  });
  observer.observe(root, {attributes:true,attributeFilter:['data-session-pending']});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialState, {once:true});
  else initialState();
  document.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return;
    if (url.pathname === location.pathname && url.search === location.search) return;
    if (url.pathname.startsWith('/api/') || (/\.[a-z0-9]+$/i.test(url.pathname) && !/\.html?$/i.test(url.pathname))) return;
    queueMicrotask(() => { if (!event.defaultPrevented) show(labelFor(url)); });
  });
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', event => { if (event.persisted || !root.hasAttribute('data-session-pending')) hide(); });
})();
