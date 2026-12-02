(() => {
  const dialog=document.createElement('dialog');
  dialog.className='visibility-dialog';
  dialog.setAttribute('aria-labelledby','visibility-title');
  dialog.innerHTML='<h2 id="visibility-title"></h2><p class="visibility-trip"></p><p data-explanation></p><p class="visibility-error" role="status"></p><div class="visibility-actions"><button type="button" data-visibility-cancel>取消</button><button type="button" class="visibility-confirm" data-visibility-confirm></button></div>';
  document.body.append(dialog);
  const title=dialog.querySelector('h2'),trip=dialog.querySelector('.visibility-trip');
  const explanation=dialog.querySelector('[data-explanation]'),status=dialog.querySelector('[role=status]');
  const confirm=dialog.querySelector('[data-visibility-confirm]'),cancel=dialog.querySelector('[data-visibility-cancel]');
  let request=null,saving=false;

  async function api(body){
    const response=await fetch('/api/cloud/routes',{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Travel-Request':'1'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error||'暂时无法更新，请重试'),{status:response.status});
    return data;
  }
  function close(){
    request=null;saving=false;
    if(dialog.open)dialog.close();
  }
  function complete(current){
    close();
    window.dispatchEvent(new CustomEvent('travel-visibility-changed',{detail:{slug:current.slug,visibility:current.visibility}}));
  }
  async function open(slug,visibility){
    if(saving)return;
    const current={slug,visibility,operationId:crypto.randomUUID()};
    request=current;
    const priv=visibility==='private';
    title.textContent=priv?'设为私人行程？':'公开这趟行程？';
    trip.textContent='';status.textContent='正在读取行程…';
    explanation.textContent=priv?'仅创建者和管理者可见。公开列表会移除这趟行程，其他人的旧链接也将失效。':'访客可以查看行程和之后保存的修改。请确认地点和备注适合公开，旅行账本和私人入住资料不会随行程公开。';
    confirm.textContent=priv?'确认设为私人':'确认公开';confirm.disabled=true;cancel.disabled=false;
    if(!dialog.open)dialog.showModal();
    try{
      const data=await api();
      if(request!==current || !dialog.open)return;
      const route=data.routes.find(r=>r.slug===slug);
      if(!route?.canManage)throw new Error('只有创建者或管理者可以设置可见性。');
      if(route.visibility===visibility){complete(current);return;}
      current.revision=data.revision;
      trip.textContent=route.title;status.textContent='';confirm.disabled=false;
    }catch(error){
      if(request!==current || !dialog.open)return;
      status.textContent=error.message;confirm.disabled=false;confirm.textContent='重新读取';
    }
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-route-visibility]');
    if(button)open(button.dataset.routeVisibility,button.dataset.visibility);
  });
  cancel.onclick=()=>{if(!saving)close();};
  confirm.onclick=async()=>{
    const current=request;
    if(!current || saving)return;
    if(current.revision===undefined){open(current.slug,current.visibility);return;}
    saving=true;confirm.disabled=true;cancel.disabled=true;status.textContent='正在保存…';
    try{
      await api({slug:current.slug,visibility:current.visibility,baseRevision:current.revision,operationId:current.operationId,action:'visibility',confirm:true});
      if(request===current)complete(current);
    }catch(error){
      if(request!==current)return;
      status.textContent=error.message;
      if(error.status===409){delete current.revision;confirm.textContent='读取最新设置';}
    }finally{
      if(request===current){saving=false;confirm.disabled=false;cancel.disabled=false;}
    }
  };
  dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();else request=null;});
  window.addEventListener('travel-account-switched',close);
})();
