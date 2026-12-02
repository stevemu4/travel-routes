/* One published itinerary for the page, maps, weather and exports. Public data only. */
(() => {
  const states=new Map(),pending=new Map(),key=slug=>'travel-route:v1:'+slug;
  function valid(value){return Number.isSafeInteger(value?.revision)&&Array.isArray(value.days)&&value.days.length>0&&value.days.every(d=>d&&typeof d.d==='string'&&typeof d.t==='string'&&Array.isArray(d.s)&&d.s.every(s=>s&&typeof s.id==='string'&&typeof s.n==='string'&&(s.ll===null||(Array.isArray(s.ll)&&s.ll.length===2&&s.ll.every(Number.isFinite)))));}
  async function load(slug,{required=false}={}){
    if(pending.has(slug))return pending.get(slug);
    const operation=(async()=>{
      try{localStorage.removeItem(key(slug));}catch{}
      try{
        if(navigator.onLine===false)throw new Error('当前离线');
        const response=await fetch('/api/cloud/routes/'+encodeURIComponent(slug),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});
        if(!response.ok)throw new Error('行程更新未完成');
        const data=await response.json();if(!valid(data))throw new Error('行程数据无法读取');
        const state={...data,online:true};states.set(slug,state);
        
        return state;
      }catch(error){
        if(required)throw error;
        const state={revision:0,canEdit:false,online:false,denied:true};
        states.set(slug,state);return state;
      }
    })();pending.set(slug,operation);
    try{return await operation;}finally{pending.delete(slug);}
  }
  window.TravelRoutes={load,state:slug=>states.get(slug),apply:(trip,state)=>({...trip,...(state?.route||{}),...(state?.days?{days:state.days}:{})})};
  const slug=window.TRIP?.slug||new URLSearchParams(location.search).get('trip')||window.TRAVEL_KIT_ROUTES?.[0]?.slug;
  window.travelRouteReady=(async()=>{
    const statePromise=slug?load(slug):null;
    const catalog=window.travelCatalogReady?await window.travelCatalogReady:null;
    if(catalog){
      window.TRAVEL_EXPORT_ROUTES=catalog.routes.filter(t=>!t.archived||t.slug===slug);
      if(window.TRAVEL_KIT_ROUTES)window.TRAVEL_KIT_ROUTES=catalog.routes.filter(t=>!t.archived||t.slug===slug);
    }
    if(!slug)return;
    const state=await statePromise;
    if(state?.denied){window.TRIP=null;window.TRAVEL_KIT_ROUTES=[];document.querySelectorAll('#wrap,.mobilebar,.trip-page-actions').forEach(el=>{el.hidden=true;el.style.display='none';});const title=document.querySelector('.trip-heading h1');if(title)title.textContent='无法读取这趟旅程，请检查权限或网络后重试';return;}
    if(window.TRAVEL_DYNAMIC_ROUTE){
      const definition=state.route||catalog?.routes.find(t=>t.slug===slug);
      if(!definition){
        document.querySelector('.trip-heading h1').textContent='暂时无法打开这趟旅程';
        document.querySelector('.trip-heading p').textContent='请检查链接，或联网后刷新重试。';
        document.querySelectorAll('#wrap,.mobilebar,.trip-page-actions').forEach(el=>{el.hidden=true;el.style.display='none';});
        return;
      }
      window.TRIP=window.TravelRoutes.apply(definition,state);
    }else if(window.TRIP)window.TRIP=window.TravelRoutes.apply(window.TRIP,state);
    if(window.TRAVEL_KIT_ROUTES)window.TRAVEL_KIT_ROUTES=window.TRAVEL_KIT_ROUTES.map(t=>t.slug===slug?window.TravelRoutes.apply(t,state):t);
    if(window.TRIP){
      const trip=window.TRIP;
      document.title=trip.pageTitle||trip.title;
      document.querySelector('#map')?.setAttribute('aria-label',trip.title+'地图');
      const title=document.querySelector('.trip-heading h1'),subtitle=document.querySelector('.trip-heading p');
      if(title)title.textContent=trip.title;if(subtitle)subtitle.textContent=trip.dateRange+(trip.totalDistance?' · '+trip.totalDistance:'');
      const facts=document.querySelector('.route-context>span');if(facts)facts.textContent=trip.days.length+' 天 · '+trip.days.reduce((n,d)=>n+d.s.length,0)+' 次停靠';
      const overview=document.querySelector('#overviewchip');if(overview){overview.setAttribute('aria-label','全部 '+trip.days.length+' 天');overview.textContent='看全部 '+trip.days.length+' 天';}
      document.querySelectorAll('.prep-links a').forEach(a=>{const u=new URL(a.href);u.searchParams.set('trip',slug);a.href=u.pathname+u.search;});
      if(trip.dynamic){
        const offline=document.querySelector('#save-offline');if(offline){offline.hidden=true;offline.style.display='none';}
        if(!trip.days.some(d=>d.s.length))document.querySelector('.daily-condition').hidden=true;
        document.querySelector('#before-you-go>p').textContent='在每天的“编辑安排”中添加地点、酒店和备注。';
        const credits=document.querySelector('#side>.photo-credit');if(credits)credits.hidden=true;
        const label=document.querySelector('.map-note>span');if(label)label.textContent='JOURNEY / ON THE MAP';
      }
    }
  })();
})();
