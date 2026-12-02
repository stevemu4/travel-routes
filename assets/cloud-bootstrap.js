(() => {
  const status = document.getElementById('cloud-status');
  const open = document.getElementById('account-open');
  let ready = false;
  const fail = () => {
    if (ready) return;
    status.textContent = '账号功能未能加载，本机记录仍保留。';
    status.setAttribute('data-state', 'error');
    open.textContent = '重新加载账号';
    open.onclick = () => {
      const url = new URL(location.href);
      url.searchParams.set('app-refresh', Date.now().toString());
      location.replace(url.href);
    };
  };
  const timer = setTimeout(fail, 20000);
  window.addEventListener('travel-account-client-ready', () => {
    ready = true;
    clearTimeout(timer);
  }, {once:true});
  open.onclick = () => { status.textContent = '登录功能正在加载，请稍候…'; };
  import('/assets/cloud.js?v=11').then(() => {
    if (!('serviceWorker' in navigator) || navigator.connection?.saveData) return;
    const warm = () => navigator.serviceWorker.ready.then(registration => registration.active?.postMessage({type:'CACHE_PAGE',path:location.pathname})).catch(() => {});
    if (window.requestIdleCallback) window.requestIdleCallback(warm,{timeout:5000});else setTimeout(warm,3000);
  }).catch(() => { clearTimeout(timer); fail(); });
})();
