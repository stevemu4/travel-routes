/* Public journey index. Editing credentials are never persisted with the index. */
(() => {
  const key='travel-route-catalog:v1';try{localStorage.removeItem(key);Object.keys(localStorage).filter(k=>k.startsWith('travel-route:v1:')).forEach(k=>localStorage.removeItem(k));}catch{}
  const valid=d=>Number.isSafeInteger(d?.revision)&&Array.isArray(d.routes)&&d.routes.every(t=>/^[a-z0-9-]{1,80}$/.test(t.slug)&&typeof t.title==='string'&&Array.isArray(t.days));
  const href=t=>t.dynamic?'/trip/?trip='+encodeURIComponent(t.slug):'/'+encodeURIComponent(t.slug)+'/';
  let pending;
  async function load({required=false}={}){
    if(pending){const result=await pending;if(required&&!result?.online)throw new Error('暂时无法载入旅程，请联网后重试');return result;}
    pending=(async()=>{
      try{
        const r=await fetch('/api/cloud/routes',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!r.ok)throw new Error('暂时无法载入旅程，请重试');
        const data=await r.json();if(!valid(data))throw new Error('旅程列表暂时无法读取');
        try{localStorage.removeItem(key);}catch{}
        return {...data,online:true};
      }catch(e){
        if(required)throw e;
        try{localStorage.removeItem(key);}catch{}
        return null;
      }
    })();try{return await pending;}finally{pending=null;}
  }
  window.TravelCatalog={load,href};
  window.travelCatalogReady=load().then(data=>{window.travelCatalog=data;return data;});
})();
