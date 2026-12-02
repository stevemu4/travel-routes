(() => {
  const root=document.getElementById('ad-budget');if(!root)return;
  const $=id=>document.getElementById(id),steps=[0,0.05,0.1,0.25,0.5,1,2,5,10,20,50,100];
  let user=null,revision=0,epoch=0,busy=false,loaded=false;
  const controls=()=>root.querySelectorAll('input,button');
  let saved=null;
  const amount=()=>$('ad-budget-unlimited').checked?null:$('ad-budget-number').valueAsNumber;
  function label(){
    const value=amount();
    const text=value===null?'不设金额上限':!Number.isFinite(value)?'请输入金额':value===0?'暂停新 AI 调用':'$'+value.toFixed(2)+' / 天';
    $('ad-budget-value').textContent=text;
    $('ad-budget-slider').setAttribute('aria-valuetext',text);
  }
  function enable(){
    const disabled=busy||!loaded;
    controls().forEach(x=>x.disabled=disabled);
    $('ad-budget-reload').disabled=busy||user?.role!=='admin';
    if(disabled)return;
    $('ad-budget-slider').disabled=$('ad-budget-number').disabled=$('ad-budget-unlimited').checked;
    const next=amount();
    $('ad-budget-save').disabled=next===saved || (next!==null && !$('ad-budget-number').checkValidity());
  }
  async function request(method='GET',body){const r=await fetch('/api/cloud/admin/ai-settings',{method,credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json','X-Travel-Request':'1'}:{},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});const d=await r.json();if(!r.ok)throw new Error(d.error||'预算暂时无法保存');return d;}
  function show(d){saved=d.budgetUsd;revision=d.revision;const amount=d.budgetUsd??0.05;$('ad-budget-unlimited').checked=d.budgetUsd===null;$('ad-budget-number').value=amount;$('ad-budget-slider').value=steps.reduce((best,v,i)=>Math.abs(v-amount)<Math.abs(steps[best]-amount)?i:best,0);loaded=true;label();}
  async function load(){if(user?.role!=='admin'||busy)return;const ticket=epoch;busy=true;enable();try{const d=await request();if(ticket===epoch){show(d);$('ad-budget-status').textContent='当前设置已载入。';}}catch(e){if(ticket===epoch)$('ad-budget-status').textContent=e.message;}finally{if(ticket===epoch){busy=false;enable();}}}
  function edited() {
    label(); enable();
    $('ad-budget-status').textContent=amount()===saved?'':'尚未保存';
  }
  $('ad-budget-slider').oninput=()=>{
    $('ad-budget-number').value=steps[Number($('ad-budget-slider').value)];
    edited();
  };
  $('ad-budget-number').oninput=()=>{
    const value=amount();
    if(Number.isFinite(value))$('ad-budget-slider').value=steps.reduce((best,v,i)=>Math.abs(v-value)<Math.abs(steps[best]-value)?i:best,0);
    edited();
  };
  $('ad-budget-unlimited').onchange=edited;
  $('ad-budget-form').onsubmit=async e=>{e.preventDefault();if(busy||!loaded||$('ad-budget-save').disabled||user?.role!=='admin')return;const ticket=epoch,budgetUsd=$('ad-budget-unlimited').checked?null:Number($('ad-budget-number').value);busy=true;enable();$('ad-budget-status').textContent='正在保存…';try{const d=await request('PUT',{baseRevision:revision,budgetUsd});if(ticket===epoch){show(d);window.TravelMotion?.completed($('ad-budget-form').querySelector('[type=submit]'));$('ad-budget-status').textContent='已保存，对接下来的新请求生效。';document.getElementById('ad-ai-refresh').click();}}catch(e){if(ticket===epoch)$('ad-budget-status').textContent=e.message+'；可点击重新读取。';}finally{if(ticket===epoch){busy=false;enable();}}};
  $('ad-budget-reload').onclick=load;
  function clear(){epoch++;user=null;loaded=false;busy=false;root.hidden=true;$('ad-budget-number').value='0.05';$('ad-budget-unlimited').checked=false;$('ad-budget-value').textContent='';$('ad-budget-status').textContent='';enable();}
  window.addEventListener('travel-account-switched',clear);
  window.addEventListener('travel-account-state',e=>{if(user?.id===e.detail?.id&&user?.role===e.detail?.role)return;clear();user=e.detail;if(user?.role==='admin'){root.hidden=false;load();}});
  enable();
})();
