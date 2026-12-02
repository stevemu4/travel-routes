(() => {
  const get = id => document.getElementById(id);
  let mode = 'login', busy = false, intent = 0;
  function destination() {
    const value = new URLSearchParams(location.search).get('next') || '/';
    try {
      const url = new URL(value, location.origin);
      if (!value.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value) || url.origin !== location.origin || /^\/(?:login|api)(?:\/|$)/.test(url.pathname)) return '/';
      return url.pathname + url.search + (url.hash || location.hash);
    } catch { return '/'; }
  }
  const enter = () => { get('recovery-code').textContent = ''; location.replace(destination()); };
  async function api(path, data) {
    const response = await fetch('/api/cloud/' + path, {method: data ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: data ? {'Content-Type': 'application/json', 'X-Travel-Request': '1'} : {}, body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(30000)});
    let value; try { value = await response.json(); } catch { throw new Error('登录服务响应异常，请稍后重试。'); }
    if (!response.ok) throw new Error(value.error || '登录未完成，请稍后重试。');
    return value;
  }
  const submitLabels = {login:'登录旅行站', register:'注册并继续', recover:'重置密码并继续'};
  const pendingLabels = {login:'正在登录…', register:'正在创建账号…', recover:'正在重置密码…'};
  const guestLabel = get('guest-enter').textContent;
  function setPending(action) {
    busy = Boolean(action);
    for (const id of ['mode-login','mode-register','mode-recover','guest-enter','login-submit']) get(id).disabled = busy;
    for (const id of ['username','password','recovery-input']) get(id).readOnly=busy;
    get('login-form').setAttribute('aria-busy', String(busy));
    get('login-submit').textContent = pendingLabels[action] || submitLabels[mode];
    get('guest-enter').textContent = action === 'guest' ? '正在打开公开行程…' : guestLabel;
  }
  function clearError() {
    get('login-error').textContent = '';
    get('login-form').querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
  }
  function change(next) {
    if (busy || next === mode) return;
    intent++; mode = next;
    get('login-title').textContent = {login:'欢迎回来', register:'创建你的账号', recover:'找回旅行账号'}[mode];
    get('login-description').textContent = {login:'登录后管理行程、账本、清单和备忘。', register:'创建账号，使用行程规划、记账和备忘工具。', recover:'输入恢复码，并为账号设置新密码。'}[mode];
    get('login-submit').textContent = submitLabels[mode];
    get('mode-recover').hidden = mode !== 'login';
    get('name-hint').hidden = mode !== 'register';
    get('password').placeholder = mode === 'login' ? '输入密码' : '至少 6 个字符';
    get('mode-login').setAttribute('aria-pressed', String(mode === 'login'));
    get('mode-register').setAttribute('aria-pressed', String(mode === 'register'));
    get('recovery-field').hidden = mode !== 'recover';
    get('password-label').textContent = mode === 'recover' ? '新密码' : '密码';
    get('password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    get('password').value = ''; get('password').type = 'password';
    get('password-show').textContent = '显示'; get('password-show').setAttribute('aria-pressed','false'); get('password-show').setAttribute('aria-label','显示密码');
    clearError(); get('login-status').textContent = '';
  }
  for (const value of ['login','register','recover']) get('mode-' + value).onclick = () => change(value);
  get('login-form').addEventListener('input', event => {
    intent++;
    const invalid = get('login-form').querySelector('[aria-invalid]');
    if (!invalid || invalid === event.target) clearError();
  });
  get('password-show').onclick = () => {
    const show = get('password').type === 'password'; get('password').type = show ? 'text' : 'password';
    get('password-show').textContent = show ? '隐藏' : '显示'; get('password-show').setAttribute('aria-pressed', String(show)); get('password-show').setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  };
  get('login-form').onsubmit = async event => {
    event.preventDefault(); if (busy) return;
    const name = get('username').value.trim().toLowerCase(), password = get('password').value, recoveryCode = get('recovery-input').value.trim();
    clearError();
    const error = (text,id) => { get('login-error').textContent = text; get(id).setAttribute('aria-invalid','true'); get(id).focus(); };
    if (!/^[a-z0-9][a-z0-9_-]{3,39}$/.test(name)) return error('账号名需为 4–40 位字母、数字、下划线或短横线，首位为字母或数字。','username');
    if (password.length < 6 || password.length > 128) return error('密码长度需为 6–128 位。','password');
    if (mode === 'recover' && !recoveryCode) return error('请输入恢复码或临时重置码。','recovery-input');
    intent++; setPending(mode); get('login-status').textContent = '';
    try {
      const result = await api(mode, {name,password,recoveryCode});
      if (!result.user?.id) throw new Error('未能确认登录状态，请重试。');
      get('password').value = ''; get('recovery-input').value = ''; get('login-status').textContent = '';
      if (result.recoveryCode) { get('login-fields').hidden = true; get('login-recovery').hidden = false; get('recovery-code').textContent = result.recoveryCode; get('recovery-copy').focus(); }
      else enter();
    } catch (e) { get('login-error').textContent = e.name === 'TimeoutError' || e instanceof TypeError ? '连接失败，请检查网络后重试。' : e.message; get('login-status').textContent = ''; }
    finally { setPending(null); }
  };
  get('recovery-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(get('recovery-code').textContent); get('copy-status').textContent = '已复制，请保存到安全的位置。';get('recovery-copy').dataset.copied='true'; }
    catch { get('copy-status').textContent = '自动复制不可用，请手动选择上方恢复码保存。'; }
  };
  get('recovery-download').onclick=()=>{
    const code=get('recovery-code').textContent;
    const url=URL.createObjectURL(new Blob(['旅行站账号：'+get('username').value.trim()+'\n恢复码：'+code+'\n请保存在私人位置。'],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='旅行站恢复码.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    get('copy-status').textContent='已生成恢复码文件，请妥善保存。';
  };
  get('recovery-continue').onclick = enter;
  get('guest-enter')?.addEventListener('click', async () => {
    if(busy)return;intent++;setPending('guest');clearError();get('login-status').textContent='';
    try{await api('guest',{});location.replace('/guest/');}
    catch(e){get('login-error').textContent=e.message;}
    finally{setPending(null);}
  });
  // New worker deletes old public caches; account/local drafts are never deleted.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js?v=8', {updateViaCache:'none'}).catch(() => {});
  if ('caches' in window) caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('travel-routes-')).map(key => caches.delete(key)))).catch(() => {});
  const probe = intent;
  api('me').then(result => { if (intent === probe && result.user?.id) enter(); }).catch(() => { if (intent === probe) get('login-status').textContent = '暂时无法连接账号服务，请检查网络后登录。'; });
})();
