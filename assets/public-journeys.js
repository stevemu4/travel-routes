/* Published personal journeys join the same visible catalogue as all other public routes. */
(() => {
 const status=document.querySelector('#public-list-status');if(!status)return;
 let serial=0, signature;
 async function load(){
  const ticket=++serial;
  const retry=status.querySelector('[data-retry-public]');
  if(retry){retry.disabled=true;retry.textContent='正在读取…';}
  function publish(items){
   const next=JSON.stringify(items);
   if(next===signature)return;
   signature=next;window.travelPublicJourneys={items};
   window.dispatchEvent(new Event('travel-public-journeys'));
  }
  try{
   const r=await fetch('/api/cloud/journeys?scope=public',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw new Error('unavailable');const data=await r.json();if(!Array.isArray(data.journeys))throw new Error('invalid');if(ticket!==serial)return;
   status.hidden=true;status.replaceChildren();publish(data.journeys);
  }catch{if(ticket!==serial)return;publish([]);status.hidden=false;
   if(retry){retry.disabled=false;retry.textContent='重新加载';}
   else status.innerHTML='部分公开行程暂时未能加载。<button type="button" data-retry-public>重新加载</button>';}
 }
 status.addEventListener('click',e=>{if(e.target.closest('[data-retry-public]'))load();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});load();
})();
