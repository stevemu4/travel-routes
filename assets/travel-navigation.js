(() => {
  const path = location.pathname.replace(/^\/guest(?=\/|$)/,'').split('/')[1];
  const titles = {journeys:'我的行程',create:'AI 创建行程',discover:'公开行程',journey:'行程详情'};
  document.title = (titles[path] || '公开行程') + ' · Travel Routes';
  const active = path === 'create' ? 'create' : ['journeys', 'journey'].includes(path) ? 'journeys' : 'public';
  document.querySelector(`[data-travel-nav="${active}"]`)?.setAttribute('aria-current', 'page');
  const more = document.querySelector('.travel-more');
  document.addEventListener('click', e => { if (more && !more.contains(e.target)) more.open = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && more?.open) { more.open = false; more.querySelector('summary').focus(); } });
  function updateAdminLinks(session) {
    document.querySelectorAll('[data-travel-admin],#edit-trips').forEach(el => { el.hidden = session?.user?.role !== 'admin'; });
  }
  if (window.TravelSession) updateAdminLinks(window.TravelSession);
  window.addEventListener('travel-session-verified', event => updateAdminLinks(event.detail));
})();
