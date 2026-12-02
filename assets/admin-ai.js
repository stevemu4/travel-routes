(() => {
  const $=id=>document.getElementById(id);if(!$('ad-ai'))return;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number=v=>v==null?'未知':Number(v).toLocaleString('zh-CN');
  let user=null,epoch=0,busy=false;
  $('ad-ai-date').value=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  function tab(ai){
    if(ai===!$('ad-ai').hidden)return;
    $('ad-ai').hidden=!ai;$('ad-accounts').hidden=ai;
    for(const [id,active] of [['ad-tab-ai',ai],['ad-tab-accounts',!ai]]){
      $(id).setAttribute('aria-selected',String(active));$(id).tabIndex=active?0:-1;
    }
    if(ai)load();
  }
  $('ad-tab-ai').closest('[role=tablist]')?.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const selectAI=event.key==='End'||(event.key!=='Home' && $('ad-ai').hidden);
    tab(selectAI);$(selectAI?'ad-tab-ai':'ad-tab-accounts').focus();
  });
  function clear(){epoch++;user=null;busy=false;$('ad-ai-stats').replaceChildren();$('ad-ai-config').replaceChildren();$('ad-ai-users').replaceChildren();$('ad-ai-records').replaceChildren();$('ad-ai-status').textContent='';$('ad-ai-refresh').disabled=false;}
  async function load(){
    if(user?.role!=='admin'||busy)return;busy=true;const run=++epoch;$('ad-ai-refresh').disabled=true;$('ad-ai-status').textContent='正在读取调用记录…';
    try{
      const r=await fetch('/api/cloud/admin/ai-usage?date='+encodeURIComponent($('ad-ai-date').value),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)});const data=await r.json();
      if(!r.ok)throw Object.assign(new Error(data.error||'调用记录暂不可用'),{status:r.status});if(run!==epoch)return;
      const c=data.config,t=data.totals;
      $('ad-ai-config').innerHTML=`<div><span class="ad-badge ${c.available?'':'off'}">${c.available?'可调用':!c.configured?'待配置密钥':c.budgetReady===false?'待补全预算单价':'已暂停'}</span> <strong>DeepSeek · ${esc(c.model)}</strong></div><p>每个账号每天 ${number(c.dailyLimit)} 次，全站每天 ${number(c.globalLimit)} 次。按北京时间重置；已发起的失败请求也计次。</p><p>每日预算：${c.budgetUsd==null?'未设置（调用次数仍受限）':'$'+esc(c.budgetUsd)}；当日保守预留：${data.reservedUsd==null?'未知':'$'+Number(data.reservedUsd).toFixed(4)}。预算按配置单价和每次最大用量预留，失败与超时也保留预留额度。</p><p>${c.rates.input===null||c.rates.output===null||c.rates.cached===null?'费用单价尚未完整配置，费用显示未知。':'估算单价（USD / 百万 Token）：输入 '+esc(c.rates.input)+'，缓存命中 '+esc(c.rates.cached)+'，输出 '+esc(c.rates.output)+'。'} 以服务商实际账单为准。</p><details><summary>配置说明</summary><p>在 EdgeOne 的服务端环境变量中设置 TRAVEL_AI_KEY；可选 TRAVEL_AI_MODEL、TRAVEL_AI_DAILY_LIMIT、TRAVEL_AI_GLOBAL_DAILY_LIMIT。TRAVEL_AI_ENABLED=false 可暂停生成。费用单价使用 TRAVEL_AI_INPUT_USD_PER_M、TRAVEL_AI_CACHED_USD_PER_M、TRAVEL_AI_OUTPUT_USD_PER_M。可选 TRAVEL_AI_DAILY_BUDGET_USD 设置全站每日预算（美元），需同时完整设置三项单价。金额预算优先使用上方保存的设置，无需重新部署；其他环境变量修改后需重新部署。</p><p>密钥不在此显示。记录只包含调用统计，不展示修改要求全文或私人资料。</p></details>`;
      const metrics=[['调用次数',number(t.calls)],['成功 / 失败',number(t.success)+' / '+number(t.failed)],['Token（已知部分）',number(t.total)],['估算费用（USD）',t.costMissing?'未知（'+t.costMissing+' 笔缺数据）':'$'+t.estimatedUsd.toFixed(6)]];
      $('ad-ai-stats').innerHTML=metrics.map(([k,v])=>`<div class="ad-stat"><span>${k}</span><strong>${esc(v)}</strong></div>`).join('');
      $('ad-ai-users').textContent=Object.entries(data.accounts).map(([name,count])=>name+'：'+count+' 次').join('　 · 　')||'所选日期暂无调用。';
      const names={success:'成功',failed:'失败',pending:'处理中',unknown:'结果未知'};const reasons={timeout:'模型超时',upstream:'服务商错误',credentials:'密钥或余额问题',invalid:'方案校验失败',storage:'记录保存失败'};
      $('ad-ai-records').innerHTML=data.records.map(row=>`<tr><td data-label="时间">${esc(new Date(row.startedAt).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit'}))}</td><td data-label="账号 / 行程"><strong>${esc(row.actor)}</strong><small>${esc(row.trip)}</small></td><td data-label="模型">${esc(row.model)}</td><td data-label="结果"><span class="ad-badge ${row.status==='success'?'':'off'}">${esc(names[row.status]||'未知')}</span><small>${esc(reasons[row.error]||'')}${row.appliedRevision!=null?' · 已应用 v'+row.appliedRevision:''}</small></td><td data-label="输入 / 输出 Token">${number(row.usage?.input)} / ${number(row.usage?.output)}</td><td data-label="耗时">${row.durationMs==null?'未知':(row.durationMs/1000).toFixed(1)+' 秒'}</td><td data-label="估算费用">${row.usage?.estimatedUsd==null?'未知':'$'+row.usage.estimatedUsd.toFixed(6)}</td></tr>`).join('')||'<tr><td colspan="7">暂无调用记录。配置完成后，可以从「AI 创建行程」或行程页的「AI 调整」开始使用。</td></tr>';
      $('ad-ai-status').textContent=`${data.date} · 北京时间。输入 ${number(t.input)} / 输出 ${number(t.output)} Token；${t.usageMissing} 笔用量未知，${t.pending} 笔处理中，${t.unknown} 笔结果未知。${data.truncated?'列表显示最近 100 笔，汇总包含当日全部调用。':''}`;
    }catch(e){if(run===epoch){$('ad-ai-stats').replaceChildren();$('ad-ai-records').replaceChildren();$('ad-ai-users').replaceChildren();if([401,403].includes(e.status))clear();$('ad-ai-status').textContent=e.message;}}
    finally{if(run===epoch){busy=false;$('ad-ai-refresh').disabled=false;}}
  }
  $('ad-tab-ai').onclick=()=>tab(true);$('ad-tab-accounts').onclick=()=>tab(false);$('ad-ai-refresh').onclick=load;
  $('ad-ai-date').onchange=()=>{epoch++;busy=false;load();};
  window.addEventListener('travel-account-switched',clear);
  window.addEventListener('travel-account-state',e=>{if(user?.id===e.detail?.id&&user?.role===e.detail?.role)return;clear();user=e.detail;if(!$('ad-ai').hidden)load();else if(location.hash==='#ai')tab(true);});
})();
