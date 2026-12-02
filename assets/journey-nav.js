(() => {
  const nav=document.getElementById('journey-nav');if(!nav)return;
  const slugs=JSON.parse(nav.dataset.routes);
  function update(){
    const query=new URLSearchParams(location.search).get('trip');
    const slug=/^[a-z0-9-]{1,80}$/.test(query||'')?query:slugs.find(s=>location.pathname===`/${s}/`)||slugs[0];
    const demo=document.body.hasAttribute('data-expenses-demo');
    const section=location.pathname==='/memos/'?'memos':location.pathname==='/kit/'?(location.hash==='#emergency'?'emergency':'checklist'):demo||['/expenses/','/plan/'].includes(location.pathname)?'ledger':'trip';
    const urls={memos:`/memos/?trip=${slug}`,trip:slugs.includes(slug)?`/${slug}/`:`/trip/?trip=${slug}`,checklist:`/kit/?trip=${slug}#checklist`,ledger:`/expenses/${demo?'demo/':''}?trip=${slug}`,emergency:`/kit/?trip=${slug}#emergency`};
    for(const link of nav.querySelectorAll('a')){link.href=urls[link.dataset.section];if(link.dataset.section===section)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
  }
  document.body.classList.add('has-journey-nav');update();
  window.addEventListener('hashchange',update);window.addEventListener('popstate',update);
  window.addEventListener('travel-records-change',update);window.addEventListener('travel-navigation',update);
})();
