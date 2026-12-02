(() => {
  'use strict';
  const core=window.TravelExpenses, bridge=window.travelSyncBridge;
  const standalone=document.body.dataset.expensesPage==='standalone';
  const routes=Array.isArray(window.TRAVEL_PUBLIC_ROUTES)?window.TRAVEL_PUBLIC_ROUTES:[];
  const routeBySlug=slug=>routes.find(route=>route.slug===slug);
  let routeSlug=routeBySlug(new URLSearchParams(location.search).get('trip'))?.slug||null;
  let requestedRecord=new URLSearchParams(location.search).get('record'),autoOpenRoute=true;
  const root=document.createElement('section');root.id='travel-expenses';root.hidden=true;root.setAttribute('aria-label','旅行费用账本');document.body.append(root);
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const amountFormat=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const money=c=>'¥'+amountFormat.format(c/100);
  const clone=value=>JSON.parse(JSON.stringify(value));
  const uid=()=>crypto.randomUUID();
  const today=()=>{const date=new Date();return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);};
  const button=(label,action,extra='',style='')=>`<button type="button" data-action="${action}" ${extra} class="ex-button ${style}">${label}</button>`;
  const option=(value,label,selected)=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`;
  let recordId=null, tab='overview', personFilter='', editor=null, expected=null, settingsDraft=null, noticeTimer=null, renderedSummary=null;
  let boardPerson='',boardCategory='',boardPurpose='',teamCategory='',teamPurpose='',streamLimit=30,streamScroll=0;
  let receiptAccount='local',receiptIds=new Set(),receiptScopeLoaded='',receiptImageUrl=null;
  const receipts=window.TravelReceipts;
  const receiptScope=()=>JSON.stringify([shared?.user?.id||bridge.accountId?.()||'local',current()?.shared?.sourceId||recordId]);
  let purposeDraft=null,purposeEditId='',purposeGroup='',purposeExpanded=false,scopeFilter='all',categoryFilter='',purposeFilter='',filtersOpen=false,searchText='';
  const purposeIcons={"交通":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m3 15 7-3V5a2 2 0 0 1 4 0v7l7 3v2l-7-1v4l2 1H8l2-1v-4l-7 1z\"/></svg>","住宿":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 18v-7h18v7M3 16h18M5 11V6h14v5M8 8v3m8-3v3M3 18v3m18-3v3\"/></svg>","餐饮":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 3v6a3 3 0 0 0 6 0V3M8 3v18M20 21V3c-4 2-5 6-5 10h5\"/></svg>","活动门票":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 7h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM15 7v2m0 3v2m0 3v2\"/></svg>","购物":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 8h14l2 13H3zM8 9V6a4 4 0 0 1 8 0v3\"/></svg>","其他":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z\"/><circle cx=\"12\" cy=\"10\" r=\"2.5\"/></svg>"};
  const categoryIcons={'交通/加油':'🚗','住宿':'▤','餐饮':'♨','超市':'🛒','门票活动':'🎟','通讯':'▥','签证保险':'▣','购物':'🛍','其他':'○','交通':'🚗','活动门票':'🎟'};
  const lineIcon=paths=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const purposeSymbols={...purposeIcons,'交通/加油':lineIcon('<path d="m5 7 2-4h10l2 4M3 9h18v9H3zM6 18v3m12-3v3M6 13h2m8 0h2"/>'),'超市':lineIcon('<path d="M2 3h3l3 12h11l3-9H6M9 20h.01M18 20h.01"/>'),'通讯':lineIcon('<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>'),'签证保险':lineIcon('<path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6zM8 12l3 3 5-6"/>')};
  purposeSymbols['门票活动']=purposeSymbols['活动门票'];purposeSymbols['其他']=lineIcon('<circle cx="12" cy="12" r="9"/><path d="M7 12h.01M12 12h.01M17 12h.01"/>');
  const purposeSymbol=(title,category)=>title==='机票'?purposeSymbols['交通']:title==='加油'?lineIcon('<path d="M3 21V4h10v17M2 21h12M5 7h6v5H5zM13 9h2l2 3v5a2 2 0 0 0 4 0V8l-3-3"/>'):purposeSymbols[category==='交通'?'交通/加油':category]||purposeSymbols['其他'];
  Object.assign(purposeIcons,categoryIcons);
  root.innerHTML=`<header class="ex-header"><div class="ex-actions">${button('← 我的旅行','back')}</div></header>
    <main class="ex-main"><div class="ex-heading"><div><p class="ex-eyebrow">旅行账本</p><div class="ex-title-row"><h1 id="ex-title" tabindex="-1"></h1><details id="ex-menu" class="ex-menu"><summary aria-label="账本菜单">⋯</summary><div>${button("重命名","rename-ledger","id=\"ex-rename\" hidden")}${button("成员管理","settings")}${button("邀请同行人","share")}${button("预算与公款","view",'data-view="tools"')}${button("设置预算","budgets")}${button("公款充值","pool-topup")}${button("公款保管人","pool-keeper")}${button("导出 Excel","export-csv")}${button("导出结算单","export-statement")}</div></details></div><p id="ex-context" class="ex-muted"></p></div><div class="ex-actions">${button('＋ 记一笔','add','','ex-primary')}</div></div>
    <div id="ex-notice" role="status" aria-live="polite"></div>
    <section id="ex-balance" hidden></section><div id="ex-members" class="ex-members"></div><div id="ex-content"></div>
    <section id="ex-conflicts" class="ex-panel" hidden></section><p id="ex-save-status" class="ex-footnote" role="status"></p><p class="ex-footnote">金额统一以人民币汇总，原币和当笔汇率会保留。登录后，账本随旅行自动同步。</p></main>
    <dialog id="ex-dialog" aria-labelledby="ex-dialog-title"><div class="ex-dialog-head"><h2 id="ex-dialog-title"></h2>${button('关闭','close','aria-label="关闭窗口"')}</div><form id="ex-form"><div id="ex-form-content"></div><p id="ex-error" role="alert"></p><div class="ex-dialog-footer">${button('取消','close')}<button type="submit" class="ex-button ex-primary" id="ex-submit">保存</button></div></form></dialog>`;
  const el=id=>document.getElementById(id);
  if(document.body.hasAttribute('data-expenses-demo'))root.querySelector('.ex-footnote:last-of-type').textContent='这里都是示例费用，可随意试记、修改和删除。修改仅保存在这个浏览器，不会同步到真实账号。';
  if(standalone){const account=el('travel-account');if(account)root.querySelector('.ex-header').append(account);}
  const shared=window.travelShared;
  const getRecords=()=>shared?shared.getRecords():bridge.getRecords();
  let renderingRecord,cachedRecord,writingLocal=false;
  function current(){
    if(renderingRecord)return renderingRecord;
    if(!recordId)return;
    if(cachedRecord?.id!==recordId)cachedRecord=getRecords().find(record=>record.id===recordId);
    return cachedRecord;
  }
  window.addEventListener('travel-records-change',()=>{cachedRecord=null;},true);
  window.addEventListener('travel-account-switched',()=>{cachedRecord=null;},true);
  const ledger=()=>current()?.ledger||core.blank();
  const name=id=>ledger().people.find(p=>p.id===id)?.name||'未知同行人';
  function notice(text){clearTimeout(noticeTimer);el('ex-notice').textContent=text;noticeTimer=setTimeout(()=>el('ex-notice').textContent='',8000);}
  function persist(next,stamp=JSON.stringify(current()?.ledger||null)){
    // Both storage writers validate the complete ledger and compare its expected version.
    if(current()?.shared)return shared.writeLedger(recordId,next,stamp).then(()=>{cachedRecord=null;render();});
    writingLocal=true;
    try{bridge.writeLedger(recordId,next,stamp);}finally{writingLocal=false;cachedRecord=null;}
    render();
  }
  function syncUrl(){if(!standalone)return;const url=new URL(location.href);if(recordId)url.searchParams.set('record',recordId);else url.searchParams.delete('record');if(routeSlug)url.searchParams.set('trip',routeSlug);else url.searchParams.delete('trip');history.replaceState(null,'',url);window.dispatchEvent(new Event('travel-navigation'));}
  function detailControls(){el("ex-rename").hidden=false;root.querySelector("[data-action=back]").hidden=false;root.querySelector('.ex-heading>.ex-actions').innerHTML=button('＋ 记一笔','add','','ex-primary');el('ex-menu').hidden=false;el('ex-balance').hidden=false;el('ex-members').hidden=false;root.querySelector('[data-action="back"]').textContent=standalone?'← 全部账本':'← 我的旅行';}
  function open(idValue){const record=getRecords().find(r=>r.id===idValue);if(!record)return;recordId=idValue;requestedRecord=null;autoOpenRoute=false;tab='overview';boardPerson='';boardCategory='';boardPurpose='';teamCategory='';teamPurpose='';streamLimit=30;streamScroll=0;personFilter='';scopeFilter='all';categoryFilter='';purposeFilter='';filtersOpen=false;searchText='';document.getElementById('travel-directions').hidden=true;root.hidden=false;detailControls();syncUrl();render();el('ex-title').focus();window.scrollTo({top:0});}
  function showCatalog(){stream=null;delete root.dataset.ledgerView;recordId=null;el("ex-rename").hidden=true;root.hidden=false;document.getElementById('travel-directions').hidden=true;const all=getRecords(),route=routeBySlug(routeSlug),records=all.filter(r=>!route||r.sourceRoute===route.slug).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    const requestedShared=all.find(r=>r.shared?.sourceId===requestedRecord);if(requestedShared)requestedRecord=requestedShared.id;
    if(requestedRecord&&all.some(r=>r.id===requestedRecord)){open(requestedRecord);return;}
    if(!requestedRecord&&route&&autoOpenRoute&&records.length===1){open(records[0].id);return;}
    el('ex-title').textContent=route?route.title+' · 费用':'旅行账本';el('ex-context').textContent=route?'这趟旅程的费用，单独算清楚。':'每段旅程，一本清楚的账。';el('ex-menu').hidden=true;el('ex-balance').hidden=true;el('ex-members').hidden=true;root.querySelector('[data-action="back"]').hidden=true;
    root.querySelector('.ex-heading>.ex-actions').innerHTML=(route?button('所有账本','all-ledgers')+button('关联已有账本','link-ledger'):'')+button('加入账本','join-ledger')+button(route?'＋ 新建这趟旅程的账本':'＋ 新建旅行账本','new-ledger','','ex-primary');
    el('ex-content').innerHTML=(shared&&!shared.ready?'<p class="ex-inset">正在加载共享账本…</p>':'')+(requestedRecord?'<p class="ex-inset">当前账号或本机未找到这个账本。可以登录对应的旅行账号后再打开。</p>':'')+(records.length?'<div class="ex-ledger-grid">'+records.map(r=>{const s=core.summary(r.ledger||core.blank()),route=routeBySlug(r.sourceRoute);return `<article class="ex-panel ex-ledger-card"><div><p class="ex-eyebrow">${route?esc(route.title):'独立账本'}</p><h2>${esc(r.title)}</h2><p class="ex-muted">${r.ledger?.people.length||1} 人 · ${r.ledger?.entries.filter(e=>!e.deleted).length||0} 笔记录</p></div><div class="ex-ledger-amount"><span>实际花费</span><strong>${money(s.paid)}</strong></div><div class="ex-actions">${button('打开账本 →','open-ledger',`data-id="${esc(r.id)}"`,'ex-primary')}${button('重命名','rename-ledger',`data-id="${esc(r.id)}"`)}${r.shared?(r.shared.owner?button('关闭共享','close-shared',`data-id="${esc(r.id)}"`,'ex-danger'):''):button('删除','delete-ledger',`data-id="${esc(r.id)}"`,'ex-danger')}${route?'<a class="ex-button" href="'+(window.TravelCatalog?.href(route)||'/'+encodeURIComponent(route.slug)+'/')+'">查看旅程</a>':''}</div></article>`;}).join('')+'</div>':'<section class="ex-panel ex-empty"><h2>'+(route?'这趟旅程还没有关联账本':'还没有旅行账本')+'</h2><p>'+(route?'可以新建一本，或者把已经记过的账本关联过来。':'先建一本账，记下预算、自己的消费和替大家垫付的钱。')+'</p>'+button(route?'新建这趟旅程的账本':'新建旅行账本','new-ledger','','ex-primary')+'</section>');
    el('ex-conflicts').hidden=true;el('ex-save-status').textContent=(shared?.user||shared?.offline)?shared.statusText(null):bridge.storageStatusText();
  }
  function back(){el('ex-dialog').close();recordId=null;if(standalone){requestedRecord=null;routeSlug=null;autoOpenRoute=false;syncUrl();showCatalog();el('ex-title').focus();return;}root.hidden=true;document.getElementById('travel-directions').hidden=false;bridge.showLibrary();document.getElementById('tr-my-trips').focus();}
  function linkDialog(){const candidates=getRecords().filter(r=>!r.sourceRoute||r.sourceRoute===routeSlug);if(!candidates.length){notice('暂时没有可关联的账本，可以先新建一本');return;}dialog('关联已有账本',`<p class="ex-muted">选中的账本会关联到 ${esc(routeBySlug(routeSlug).title)}，已有记录完整保留。</p><label>选择账本<select id="ex-link-record">${candidates.map(r=>option(r.id,r.title,'')).join('')}</select></label>`,'link');}
  function stat(label,cents,note='',cls=''){return `<article class="ex-stat ${cls}"><span>${esc(label)}</span><strong>${money(cents)}</strong><p>${esc(note)}</p></article>`;}
  function budgetLine(title,budget,actual,forecast){if(budget===null)return `<div class="ex-budget"><div><strong>${title}</strong><span class="ex-muted">尚未设置</span></div>${button('设置预算','budgets')}</div>`;return `<div class="ex-budget"><div><strong>${title}</strong><span>预算 ${money(budget)}</span></div><progress aria-label="${title}已用" value="${Math.min(actual,budget||1)}" max="${budget||1}"></progress><p>${actual>budget?'已超预算 '+money(actual-budget):'实际支出后剩余 '+money(budget-actual)}${forecast!==actual?' · 含计划费用后'+(forecast>budget?'预计超出 '+money(forecast-budget):'剩余 '+money(budget-forecast)):''}</p></div>`;}
  let expandedAllocations=new Set();
  function allocationRows(entry,dates){
    const members=new Map(ledger().people.map(person=>[person.id,esc(person.name)]));
    return '<table><thead><tr><th>消费日期</th><th>当天合计</th><th>每人承担</th></tr></thead><tbody>'+dates.map(date=>{
      const row=core.allocation(entry,date);
      return '<tr><th scope="row">'+esc(date)+'</th><td>'+money(row.baseCents)+'</td><td>'+row.shares.map(share=>(members.get(share.personId)||'未知同行人')+' '+money(share.cents)).join('，')+'</td></tr>';
    }).join('')+'</tbody></table>';
  }
  function allocationTable(entry,dates){
    const inForm=!entry.id, key=inForm?'draft':entry.id;
    const expanded=inForm?!!editor?.allocationOpen:expandedAllocations.has(key);
    // Closed bills never materialize their tables. Keep short live previews ready.
    const rows=expanded||(inForm&&dates.length<=14)?allocationRows(entry,dates||core.entryDates(entry)):'';
    return '<details class="ex-allocation" data-allocation="'+esc(key)+'" '+(expanded?'open':'')+'><summary>查看每天、每个人的分摊</summary><div class="ex-table-wrap">'+rows+'</div></details>';
  }
  root.addEventListener('toggle',event=>{
    const details=event.target;
    if(!details.matches?.('.ex-allocation[data-allocation]'))return;
    const inForm=!!details.closest('#ex-form');
    if(inForm&&editor?.mode==='entry')editor.allocationOpen=details.open;
    const container=details.querySelector('.ex-table-wrap');
    if(!details.open||container.firstChild)return;
    const entry=inForm?editor?.allocationEntry:ledger().entries.find(entry=>entry.id===details.dataset.allocation&&!entry.deleted);
    if(entry)container.innerHTML=allocationRows(entry,core.entryDates(entry));
  },true);
  function entryCard(e,selectedDate='',viewer=ledger().selfId){
    const daily=selectedDate&&selectedDate!=='undated'?core.allocation(e,selectedDate):null,shown=daily||e;
    const refund=renderedSummary.refunds[e.id]||0,rel=core.relation(e,viewer,ledger()),who=viewer===ledger().selfId?'你':name(viewer);
    const relationship=!rel.involved?(viewer===ledger().selfId?'与你无关':'与该成员无关'):e.type==='refund'?'退回'+who+' '+money(rel.owed):who+'摊 '+money(rel.owed);
    const paidBy=core.payers(e).map(p=>esc(name(p.member))).join('、');
    const count=e.type==='expense'?core.participants(e).length:core.participants(ledger().entries.find(o=>o.id===e.originalId)).length;
    return `<details class="ex-entry" data-entry-id="${esc(e.id)}"><summary><span class="ex-entry-icon" aria-hidden="true">${e.type==='refund'?'↩':purposeIcons[e.category]||categoryIcons['其他']}</span><span class="ex-entry-copy"><strong>${esc(e.title)}</strong><small>${paidBy}${e.type==='refund'?'收回':'付'} · ${count}人${e.status==='planned'?' · 计划':''}${e.fromPool?' · 公款':''}${receiptIds.has(e.id)?' · ▧ 仅本机':''} · <span class="ex-date-label">消费日期：</span>${esc(daily?daily.date:e.date||'未填写')}${e.dateEnd?' · '+(daily?'当日分摊':'至 '+esc(e.dateEnd)):''}</small></span><span class="ex-entry-money ${e.type==='refund'?'ex-refund':''}">${e.currency!=='CNY'?`<small>${daily&&e.dateEnd?'全笔 ':''}${esc(e.currency)} ${(e.amountMinor/10**core.CURRENCIES[e.currency]).toLocaleString('zh-CN')} ≈${daily&&e.dateEnd?money(e.baseCents):''}</small>`:''}${e.type==='refund'?'−':''}${money(shown.baseCents)}<small class="ex-relation">${daily&&e.dateEnd?'全笔':''}${esc(relationship)}</small></span></summary><div class="ex-entry-detail">${receiptIds.has(e.id)?button('▧ 小票 · 仅本机','view-receipt',`data-id="${e.id}"`):''}${e.note?'<p class="ex-note">'+esc(e.note)+'</p>':''}${e.dateEnd?'<p class="ex-muted">整笔费用 '+money(e.baseCents)+' · '+esc(e.date)+' 至 '+esc(e.dateEnd)+'（含首尾日期）</p>':''}<p class="ex-muted">录入时间：${e.createdAt?esc(new Date(e.createdAt).toLocaleString('zh-CN'))+'（当前时区）':'历史记录未留存'}</p><p>${e.type==='expense'?(daily&&e.dateEnd?'当日每人承担：':'全笔分摊：')+shown.shares.map(s=>esc(name(s.personId))+' '+money(s.cents)).join('，'):'关联支出：'+esc(ledger().entries.find(o=>o.id===e.originalId)?.title||'')+' · 按原分摊比例退回'}${refund?' · 已退 '+money(refund):''}</p>${e.dateEnd&&!daily?allocationTable(e):''}${e.currency!=='CNY'?'<p>1 '+esc(e.currency)+' = ¥'+e.rateMicros/1000000+(e.baseMode==='actual'?' · 按实际人民币扣款／退款入账':' · 按该笔固定汇率折算')+'</p>':''}<div class="ex-actions">${button('修改','edit',`data-id="${e.id}"`)}${e.type==='expense'&&e.status==='paid'&&refund<e.baseCents?button('记录退款','refund',`data-id="${e.id}"`):''}${button('删除','delete',`data-id="${e.id}"`,'ex-danger')}</div></div></details>`;}
  function renderConflicts(record){
    const items=record.shared?shared.conflictsFor(record.id):[],box=el('ex-conflicts');box.hidden=!items.length;
    box.innerHTML=items.length?'<h2>需要核对的修改</h2><p>以下本机修改没有覆盖同行人的记录，刷新后仍会保留。请核对后重新填写。</p>'+items.map(c=>{
      const v=c.local;let detail=v===null?'本机原操作：移除这一项':c.kind==='field'?(c.id==='selfId'?'本人编号：'+v:c.id==='poolKeeperId'?'本机保管人：'+name(v):c.id==='categoryBudgets'?'本机分类预算：'+JSON.stringify(v):'本机预算：'+money(v)):v?.baseCents!==undefined?'本机金额：'+money(v.baseCents)+'；原币：'+v.currency+'；日期：'+(v.date||'未填'):v?.name||v?.title||'本机原始内容已保留';
      return '<details><summary>'+esc(c.title)+'</summary><p>'+esc(c.reason)+'</p><p>'+esc(detail)+'</p></details>';
    }).join('')+button('下载保留的修改','download-conflicts')+button('已核对，清除这些副本','clear-conflicts'):'';
  }
  function transferCard(t){return `<div class="ex-transfer"><span>${esc(t.date)} · ${esc(name(t.from))} → ${esc(name(t.to))}<small>${t.type==='pool_topup'?'公款充值':t.poolMove?'公款交接':'还款'} · 不计入消费</small></span><strong>${money(t.cents)}</strong>${button('撤销记录','undo-transfer',`data-id="${t.id}"`)}</div>`;}
  function settlementView(data,s){
    const history=data.transfers.filter(t=>!t.deleted).slice().sort((a,b)=>b.date.localeCompare(a.date));
    return `<section class="ex-settlement"><div class="ex-section-head"><h2>AA／结算</h2>${button('记录其他已转账','transfer')}</div><p class="ex-muted">按当前应收与应付配对。收到或付出款项后，再标记已还。</p><div class="ex-settlement-plan">${s.settlements.map(t=>`<div class="ex-transfer"><span>${esc(name(t.from))} → ${esc(name(t.to))}</span><strong>${money(t.cents)}</strong>${button('标记已还','settle',`data-from="${t.from}" data-to="${t.to}" data-cents="${t.cents}"`)}</div>`).join('')||'<p class="ex-empty">目前已结清</p>'}</div><details class="ex-settlement-members"><summary>查看每人已付与应摊</summary><div class="ex-table-wrap"><table><thead><tr><th>成员</th><th>已付</th><th>应摊</th><th>净额</th></tr></thead><tbody>${Object.values(s.people).map(p=>`<tr><th>${esc(p.name)}</th><td>${money(p.paid)}</td><td>${money(p.owed)}</td><td>${money(p.balance)}</td></tr>`).join('')}</tbody></table></div></details>${history.length?'<h3>已记录转账</h3>'+history.map(transferCard).join(''):''}</section>`;
  }
  function personalBoard(data,s,id){
    const person=s.people[id],mine=id===data.selfId,budget=core.memberBudget(data,id);
    const actual=data.entries.filter(e=>!e.deleted&&e.status==='paid');
    // Reuse refund rounding and historical shares, including multiple payers.
    const categories=new Map();
    const rows=actual.map(entry=>{const original=entry.type==='refund'?data.entries.find(e=>e.id===entry.originalId):entry;const owed=core.relation(entry,id,data).owed;return {entry,category:purposeCategory(original.category),purpose:original.title,owed,cents:(entry.type==='refund'?-1:1)*owed};}).filter(row=>row.owed>0);
    for(const row of rows)categories.set(row.category,(categories.get(row.category)||0)+row.cents);
    const categoryRows=rows.filter(row=>row.category===boardCategory),purposes=new Map();
    for(const row of categoryRows)purposes.set(row.purpose,(purposes.get(row.purpose)||0)+row.cents);
    if(boardPurpose&&!purposes.has(boardPurpose))boardPurpose='';
    const selectedRows=categoryRows.filter(row=>!boardPurpose||row.purpose===boardPurpose);
    const subtotal=selectedRows.reduce((sum,row)=>sum+row.cents,0);
    const secondary=boardCategory?`<div class="ex-board-subfilters" role="group" aria-label="二级用途筛选">${[['',categories.get(boardCategory)||0],...[...purposes].sort((a,b)=>b[1]-a[1])].map(([purpose,cents])=>button(`<span>${esc(purpose||'全部')}</span><small>${money(cents)}</small>`,'board-purpose',`data-purpose="${esc(purpose)}" aria-pressed="${purpose===boardPurpose}"`)).join('')}</div><p class="ex-board-subtotal">${esc(boardPurpose||'全部用途')} · ${selectedRows.length} 笔 · ${mine?'我':esc(person.name)}花费 <strong>${money(subtotal)}</strong></p>`:'';

    const parts=[...categories].sort((a,b)=>b[1]-a[1]);
    const percent=budget>0?Math.round(person.owed/budget*100):null;
    const budgetText=budget===null?(mine?'尚未设置个人预算':'该成员尚未设置预算'):person.owed>budget?'已超预算 '+money(person.owed-budget):'预算还剩 '+money(budget-person.owed);
    const ring=percent===null?`<div class="ex-budget-placeholder">${mine?button(budget===null?'设置预算':'调整预算','budgets'):'<span>消费按个人应摊汇总</span>'}</div>`:`<div class="ex-budget-ring ${percent>100?'ex-over-budget':''}" style="--progress:${Math.min(100,Math.max(0,percent))*3.6}deg" role="progressbar" aria-label="个人预算使用" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100,Math.max(0,percent))}" aria-valuetext="${esc('已用 '+percent+'%，预算 '+money(budget))}"><span><strong data-percent="${percent}">${percent>999?'999%+':percent+'%'}</strong><small>预算已用</small></span></div>`;
    const heading=boardCategory?`<div class="ex-section-head"><h2>${esc(boardCategory)} · ${money(categories.get(boardCategory)||0)}</h2>${button('← 返回分类','board-categories')}</div>`:'<div class="ex-section-head"><h2>钱花在哪里</h2><span class="ex-muted">点分类看明细</span></div>';
    const matches=selectedRows.map(row=>row.entry).slice().reverse().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    const details=boardCategory?`${secondary}<div class="ex-board-details">${matches.slice(0,streamLimit).map(e=>entryCard(e,'',id)).join('')||'<p class="ex-empty">该成员在此分类没有实际消费。</p>'}</div>${matches.length>streamLimit?button('再显示 30 笔','more-entries','','ex-more-entries'):''}`:`<div class="ex-board-categories">${parts.map(([category,cents])=>button(`<span class="ex-category-symbol" aria-hidden="true">${purposeIcons[category]||'○'}</span><span><small>${esc(category)}</small><strong>${money(cents)}</strong></span><span class="ex-category-percent">${person.owed?Math.round(cents/person.owed*100)+'%':'已全退'}<br>明细 ›</span>`,'board-category',`data-category="${esc(category)}"`,'ex-category-card')).join('')||'<p class="ex-empty">还没有实际消费。计划支出不计入这里。</p>'}</div>`;
    return `<section class="ex-personal-board" aria-label="${esc(person.name)}的看板"><div class="ex-personal-summary"><div class="ex-personal-top"><div><p class="ex-muted">${mine?'我':esc(person.name)}的消费</p><strong class="ex-personal-amount" data-money="${person.owed}">${money(person.owed)}</strong><p class="ex-budget-caption">${budgetText}</p></div>${ring}</div><div class="ex-personal-footer"><span>已付（含垫付）<strong data-money="${person.paid}">${money(person.paid)}</strong></span>${button(`<span>${person.balance===0?'已结清':person.balance>0?'待收回':'待补付'} <strong data-money="${Math.abs(person.balance)}">${money(Math.abs(person.balance))}</strong></span><span aria-hidden="true">›</span>`,'view','data-view="settlement"')}</div></div>${heading}${details}<p class="ex-footnote">按该成员实际应摊计算，已扣退款；还款和公款充值不计入消费。${person.planned?'另有计划支出 '+money(person.planned)+'。':''}</p>${button('预算与公款','view','data-view="tools"')}</section>`;
  }
  function teamMemberCard(member,person,budget){
    const spent=person.owed,remaining=budget===null?null:budget-spent,over=remaining!==null&&remaining<0;
    const percent=budget>0?Math.round(spent/budget*100):spent>0&&budget===0?100:0;
    return button(`<span class="ex-team-member-head"><strong>${esc(member.name)}</strong><span class="ex-muted">个人明细 ›</span></span><span class="ex-team-member-money"><span>已花费<strong data-team-spent data-money="${spent}">${money(spent)}</strong></span><span class="${over?'ex-over-budget':''}">${over?'超出预算':'预算剩余'}<strong data-team-remaining>${remaining===null?'—':money(Math.abs(remaining))}</strong></span></span><span class="ex-team-member-budget"><span class="ex-team-budget-track ${over?'ex-over-budget':''}" aria-hidden="true"><span style="width:${Math.min(100,Math.max(0,percent))}%"></span></span><span class="ex-team-budget-caption">${budget===null?'尚未设置预算':`预算 ${money(budget)}${budget>0?' · 已用 '+percent+'%':''}`}</span></span>`,'team-person',`data-person-id="${esc(member.id)}" aria-label="${esc(member.name)}的个人看板"`,'ex-team-member');
  }
  function teamBoard(data,s){
    const budget=data.budgetCents,percent=budget>0?Math.round(s.paid/budget*100):null;
    const budgetText=budget===null?'尚未设置团队预算':s.paid>budget?'已超预算 '+money(s.paid-budget):'预算还剩 '+money(budget-s.paid);
    const ring=percent===null?`<div class="ex-budget-placeholder">${button(budget===null?'设置预算':'调整预算','budgets')}</div>`:`<div class="ex-budget-ring ${percent>100?'ex-over-budget':''}" style="--progress:${Math.min(100,Math.max(0,percent))*3.6}deg" role="progressbar" aria-label="团队预算使用" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100,Math.max(0,percent))}" aria-valuetext="${esc('已用 '+percent+'%，预算 '+money(budget))}"><span><strong data-percent="${percent}">${percent>999?'999%+':percent+'%'}</strong><small>预算已用</small></span></div>`;
    const actual=data.entries.filter(e=>!e.deleted&&e.status==='paid');
    const rows=actual.map(entry=>{
      const original=entry.type==='refund'?data.entries.find(e=>e.id===entry.originalId):entry;
      return {entry,category:purposeCategory(original.category),purpose:original.title,cents:(entry.type==='refund'?-1:1)*entry.baseCents};
    });
    const totals=new Map();
    for(const row of rows)totals.set(row.category,(totals.get(row.category)||0)+row.cents);
    const categories=[...totals].sort((a,b)=>b[1]-a[1]);
    const categoryRows=rows.filter(row=>row.category===teamCategory),purposes=new Map();
    for(const row of categoryRows)purposes.set(row.purpose,(purposes.get(row.purpose)||0)+row.cents);
    if(teamPurpose&&!purposes.has(teamPurpose))teamPurpose='';
    const selectedRows=categoryRows.filter(row=>!teamPurpose||row.purpose===teamPurpose);
    const subtotal=selectedRows.reduce((sum,row)=>sum+row.cents,0);
    const matches=selectedRows.map(row=>row.entry).slice().reverse().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    const secondary=teamCategory?`<div class="ex-board-subfilters" role="group" aria-label="团队二级用途筛选">${[['',totals.get(teamCategory)||0],...[...purposes].sort((a,b)=>b[1]-a[1])].map(([purpose,cents])=>button(`<span>${esc(purpose||'全部')}</span><small>${money(cents)}</small>`,'team-purpose',`data-purpose="${esc(purpose)}" aria-pressed="${purpose===teamPurpose}"`)).join('')}</div><p class="ex-board-subtotal">${esc(teamPurpose||'全部用途')} · ${selectedRows.length} 笔 · 团队花费 <strong>${money(subtotal)}</strong></p>`:'';
    const heading=teamCategory?`<div class="ex-section-head"><h2>${esc(teamCategory)} · ${money(totals.get(teamCategory)||0)}</h2>${button('← 返回分类','team-categories')}</div>`:'<div class="ex-section-head"><h2>团队花费分布</h2><span class="ex-muted">点分类看明细</span></div>';
    const details=teamCategory?`${secondary}<div class="ex-board-details">${matches.slice(0,streamLimit).map(e=>entryCard(e)).join('')||'<p class="ex-empty">这个分类还没有消费。</p>'}</div>${matches.length>streamLimit?button('再显示 30 笔','more-entries','','ex-more-entries'):''}`:`<div class="ex-board-categories">${categories.map(([category,cents])=>button(`<span class="ex-category-symbol" aria-hidden="true">${purposeIcons[category]||'○'}</span><span><small>${esc(category)}</small><strong>${money(cents)}</strong></span><span class="ex-category-percent">${s.paid?Math.round(cents/s.paid*100)+'%':'已全退'}<br>明细 ›</span>`,'team-category',`data-category="${esc(category)}"`,'ex-category-card')).join('')||'<p class="ex-empty">还没有实际消费，记一笔就能在这里看到。</p>'}</div>`;
    return `<section class="ex-team-board" aria-label="团队看板"><div class="ex-section-head"><h2>团队看板</h2>${budget!==null?button('调整预算','budgets'):''}</div><div class="ex-personal-summary"><div class="ex-personal-top"><div><p class="ex-muted">团队总花费 · ${data.people.length} 人</p><strong class="ex-personal-amount ex-team-total" data-money="${s.paid}">${money(s.paid)}</strong><p class="ex-budget-caption ${budget!==null&&s.paid>budget?'ex-over-budget':''}">${budgetText}</p></div>${ring}</div><div class="ex-personal-footer"><span>平均每人<strong data-money="${Math.round(s.paid/data.people.length)}">${money(Math.round(s.paid/data.people.length))}</strong></span><span>计划支出<strong data-money="${s.planned}">${money(s.planned)}</strong></span></div></div><p class="ex-footnote">含个人消费，已扣退款；还款和公款充值不算消费。</p><div class="ex-section-head"><h2>每位同行人</h2>${button('设置成员预算','budgets')}</div><div class="ex-team-members">${data.people.map(p=>teamMemberCard(p,s.people[p.id],core.memberBudget(data,p.id))).join('')}</div>${heading}${details}</section>`;
  }
  function patch(host,markup) {
    if(window.TravelMotion)window.TravelMotion.patchMarkup(host,markup);
    else host.innerHTML=markup;
    host.querySelectorAll('[data-percent]').forEach(node=>displayNumber(node,Number(node.dataset.percent),value=>value>999?'999%+':Math.round(value)+'%'));
    host.querySelectorAll('[data-money]').forEach(node=>displayNumber(node,Number(node.dataset.money),money));
  }
  function displayNumber(host,value,format) {
    if(window.TravelMotion)window.TravelMotion.animateNumber(host,value,format);
    else host.textContent=format(value);
  }
  function render(){
    if(renderingRecord)return;
    renderingRecord=current();
    try{renderRecord();}finally{renderingRecord=null;}
  }
  function renderRecord(){
    const record=current();if(!record){if(!root.hidden)back();return;}
    expandedAllocations=new Set([...el('ex-content').querySelectorAll('.ex-allocation[open]')].map(node=>node.dataset.allocation));
    loadReceiptIds();const data=ledger(),s=record.shared?core.summary(data):core.summaryOfValidatedLedger(data),self=s.people[data.selfId];renderedSummary=s;renderConflicts(record);
    el('ex-save-status').textContent=record.shared?shared.statusText(record.id):bridge.storageStatusText();
    el('ex-title').textContent=record.title;el('ex-context').textContent=data.people.length+' 人 · '+data.entries.filter(e=>!e.deleted).length+' 笔记录';
    const balanceText=self.balance===0?'已结清':(self.balance>0?'你应收 ':'你应付 ')+money(Math.abs(self.balance));
    const boardId=data.people.some(p=>p.id===boardPerson)?boardPerson:data.selfId;boardPerson=boardId;
    el('ex-members').hidden=tab!=='board';
    patch(el('ex-members'),data.people.map(p=>button(`<span class="ex-avatar">${esc([...p.name][0])}</span>${esc(p.name)}${p.id===data.selfId&&p.name!=='我'?'（我）':''}`,'board-person',`data-person-id="${p.id}" aria-pressed="${p.id===boardId}"`,'ex-board-person')).join(''));
    const collaboration=`${button('团队看板','view',`data-view="team" aria-pressed="${tab==='team'}"`)}${button('AA／结算','view',`data-view="settlement" aria-pressed="${tab==='settlement'}"`)}`;
    patch(el('ex-balance'),`<div class="ex-stream-caption">${tab==='overview'?`<span>全程 <b data-paid-total></b></span><small>${balanceText}</small>`:button('← 返回账单明细','view','data-view="overview"')}</div><div class="ex-view-actions">${button('个人看板','view',`data-view="board" aria-pressed="${tab==='board'}"`)}${data.people.length===1 && tab==='overview'?'<details><summary>同行与结算</summary>'+collaboration+'</details>':collaboration}</div>`);
    const paid=el('ex-balance').querySelector('[data-paid-total]');if(paid)displayNumber(paid,s.paid,money);
    root.dataset.ledgerView=tab;if(tab!=='overview')stream=null;
    if(tab==='team'){patch(el('ex-content'),teamBoard(data,s));return;}
    if(tab==='board'){patch(el('ex-content'),personalBoard(data,s,boardId));return;}
    if(tab==='settlement'){patch(el('ex-content'),settlementView(data,s));return;}
    if(tab==='tools'){patch(el('ex-content'),enhancements(data,s));return;}
    const originalOf=e=>e.type==='refund'?(data.entries.find(o=>o.id===e.originalId)||e):e;
    const categories=[...new Set(core.CATEGORIES.map(purposeCategory))];
    const purposes=[...new Set(data.entries.filter(e=>!e.deleted&&purposeCategory(originalOf(e).category)===categoryFilter).map(e=>originalOf(e).title))];
    if(purposeFilter&&!purposes.includes(purposeFilter))purposeFilter='';
    const entries=data.entries.filter(e=>{
      if(e.deleted)return false;const origin=originalOf(e);
      return (!personFilter||core.relation(e,personFilter,data).involved)&&(!categoryFilter||purposeCategory(origin.category)===categoryFilter)&&(!purposeFilter||origin.title===purposeFilter)&&(!searchText||(e.title+' '+(e.note||'')).toLowerCase().includes(searchText.toLowerCase()))&&(scopeFilter!=='mine'||core.relation(e,data.selfId,data).involved);
    }).slice().reverse();
    const route=routeBySlug(record.sourceRoute),trash=data.entries.filter(e=>e.deleted);
    const transfers=data.transfers.filter(t=>!t.deleted&&!categoryFilter&&(!personFilter||t.from===personFilter||t.to===personFilter)&&(scopeFilter!=='mine'||t.from===data.selfId||t.to===data.selfId)&&(!searchText||(name(t.from)+' '+name(t.to)+' '+(t.type==='pool_topup'?'公款充值':t.poolMove?'公款交接':'还款')).includes(searchText)));
    const rows=[...entries.map(entry=>({entry,date:entry.date||'',createdAt:entry.createdAt||''})),...transfers.map(transfer=>({transfer,date:transfer.date||'',createdAt:''}))].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
    const groupByKey=new Map(),groupForDate=new Map();
    for(const [index,row] of rows.entries()){
      let info=groupForDate.get(row.date);if(!info){info=core.dayGroup(row.date,route);groupForDate.set(row.date,info);}let group=groupByKey.get(info.key);
      if(!group){group={...info,total:0,rows:[]};groupByKey.set(info.key,group);}if(index<streamLimit)group.rows.push(row);
      if(row.entry?.status==='paid'){const amount=row.entry.baseCents;group.total+=(row.entry.type==='refund'?-1:1)*amount;}
    }
    const activeFilters=[categoryFilter,personFilter].filter(Boolean).length;
    const filterChoices=(kind,label,choices,selected)=>`<div class="ex-filter-row"><span class="ex-filter-label">${label}</span><div id="ex-${kind}-filter" class="ex-filter-options" role="group" aria-label="${label}">${choices.map(([value,title])=>button(esc(title),'filter-choice',`data-kind="${kind}" data-value="${esc(value)}" aria-pressed="${value===selected}"`,'ex-filter-choice')).join('')}</div></div>`;
    const hasLedgerRows=data.entries.some(entry=>!entry.deleted)||data.transfers.some(t=>!t.deleted);
    const filterPath=[personFilter?name(personFilter):'所有人',categoryFilter,purposeFilter].filter(Boolean).join(' / ');

    const controls=`<div class="ex-filter-bar"><div class="ex-filter-chips"><div class="ex-filter-scope" role="group" aria-label="流水筛选">${[['all','全部'],['mine','与我相关']].map(([v,label])=>button(label,'scope-filter',`data-scope="${v}" aria-pressed="${scopeFilter===v}"`)).join('')}</div>${button(`${lineIcon('<path d="M4 7h16M4 17h16M9 4v6M15 14v6"/>')}<span>筛选${activeFilters?' · '+activeFilters:''}</span><span class="ex-filter-chevron" aria-hidden="true">${filtersOpen?'⌃':'⌄'}</span>`,'toggle-filters',`aria-expanded="${filtersOpen}" aria-controls="ex-filter-fields"`,'ex-filter-toggle'+(activeFilters?' is-filtered':''))}</div><label class="ex-search"><span class="ex-sr-only">搜索标题和备注</span><input id="ex-search" type="search" placeholder="搜索标题和备注" value="${esc(searchText)}"></label><div id="ex-filter-fields" class="ex-filter-fields" ${filtersOpen?'':'hidden'}><div class="ex-filter-menu-head"><p class="ex-filter-result" role="status"><strong>${rows.length} 笔账目</strong><span>${esc(filterPath)}</span></p>${button('重置','reset-filters',activeFilters?'':'disabled')}</div>${filterChoices('person','成员',[['','所有人'],...data.people.map(p=>[p.id,p.name])],personFilter)}${filterChoices('category','分类',[['','全部'],...categories.map(c=>[c,c])],categoryFilter)}${categoryFilter?filterChoices('purpose','用途',[['','全部'],...purposes.map(p=>[p,p])],purposeFilter):''}</div></div>`;
    const footer=`${rows.length>streamLimit?button('再显示 30 笔（还有 '+(rows.length-streamLimit)+' 笔）','more-entries','','ex-more-entries'):''}${trash.length?'<details class="ex-panel ex-trash"><summary>已删除（'+trash.length+'）</summary>'+trash.map(e=>'<div class="ex-transfer"><span>'+esc(e.title)+' · '+money(e.baseCents)+'</span>'+button('恢复','restore',`data-id="${e.id}"`)+'</div>').join('')+'</details>':''}`;
    updateStream(data,groupByKey,controls,footer,hasLedgerRows);
  }
  let stream=null;
  function updateStream(data,groupByKey,controls,footer,hasLedgerRows){
    const host=el('ex-content');
    if(!stream||stream.record!==recordId||stream.list.parentNode!==host){
      host.innerHTML='<div class="ex-stream-controls"></div><div class="ex-stream-list"></div><div class="ex-stream-footer"></div>';
      stream={record:recordId,controls:host.children[0],list:host.children[1],footer:host.children[2],groups:new Map(),rows:new Map()};
    }
    const view=stream;
    if(view.controlMarkup!==controls){patch(view.controls,controls);view.controlMarkup=controls;}
    if(view.footerMarkup!==footer){patch(view.footer,footer);view.footerMarkup=footer;}
    const groups=[...groupByKey.values()].filter(g=>g.rows.length);
    const visible=new Set(groups.flatMap(g=>g.rows.map(r=>(r.entry||r.transfer).id)));
    const family=new Map(),originals=new Map();
    for(const entry of data.entries){
      if(entry.type==='expense')originals.set(entry.id,entry);
      else if(!entry.deleted){
        let refunds=family.get(entry.originalId);if(!refunds){refunds=[];family.set(entry.originalId,refunds);}
        refunds.push([entry.id,entry.baseCents]);
      }
    }
    const memberStamp=JSON.stringify([data.selfId,data.people.map(p=>[p.id,p.name])]);
    const peopleChanged=memberStamp!==view.memberStamp;view.memberStamp=memberStamp;
    function reconcile(){
      for(const [id,saved] of view.rows)if(!visible.has(id)){saved.node.remove();view.rows.delete(id);}
      for(const [key,section] of view.groups)if(!groupByKey.get(key)?.rows.length){section.remove();view.groups.delete(key);}
      if(!groups.length){
        const message=hasLedgerRows?'没有符合条件的记录。':'还没有账目。点「记一笔」记录第一笔费用。';
        if(!view.empty){view.empty=document.createElement('section');view.empty.className='ex-panel ex-empty';view.list.append(view.empty);}
        if(view.empty.textContent!==message)view.empty.textContent=message;
        return;
      }
      view.empty?.remove();view.empty=null;
      let groupCursor=view.list.firstElementChild;
      for(const group of groups){
        let section=view.groups.get(group.key);
        if(!section){section=document.createElement('section');section.className='ex-day-group';section.dataset.rowKey='day-'+group.key;section.innerHTML='<h2><span></span><small></small></h2>';view.groups.set(group.key,section);}
        const heading=section.firstElementChild, total='小计 '+money(group.total);
        if(heading.firstElementChild.textContent!==group.title)heading.firstElementChild.textContent=group.title;
        if(heading.lastElementChild.textContent!==total)heading.lastElementChild.textContent=total;
        let cursor=heading.nextElementSibling;
        for(const row of group.rows){
          const item=row.entry||row.transfer;
          const signature=JSON.stringify([item,renderedSummary.refunds[item.id],receiptIds.has(item.id),
            item.type==='refund'?originals.get(item.originalId):null,item.type==='refund'?family.get(item.originalId):null]);
          let saved=view.rows.get(item.id);
          if(!saved||peopleChanged||saved.signature!==signature){
            const markup=row.transfer?transferCard(item):entryCard(item);
            const template=document.createElement('template');template.innerHTML=markup;const fresh=template.content.firstElementChild;
            if(saved&&saved.node.tagName===fresh.tagName){patch(saved.node,fresh.innerHTML);saved.signature=signature;}
            else{saved?.node.remove();saved={node:fresh,signature};view.rows.set(item.id,saved);}
          }
          if(saved.node!==cursor)section.insertBefore(saved.node,cursor);
          cursor=saved.node.nextElementSibling;
        }
        if(section!==groupCursor)view.list.insertBefore(section,groupCursor);
        groupCursor=section.nextElementSibling;
      }
    }
    const candidates=[...view.groups.values(),...[...view.rows.values()].map(row=>row.node)];
    if(window.TravelMotion)window.TravelMotion.flipList(candidates,reconcile);else reconcile();
  }
  const guardedModes=new Set(['entry','new','rename','settings','budgets','pool-keeper','pool-topup','transfer']);
  function formSnapshot(){
    const fields=[...el('ex-form-content').querySelectorAll('input,select,textarea')].filter(input=>
      !input.disabled&&!input.readOnly&&!input.closest('#ex-calendar')
    );
    return JSON.stringify(fields.map(input=>input.id==='ex-entry-rate'&&!editor.rateEdited?(editor.initialRate||''):input.type==='checkbox'||input.type==='radio'?input.checked:input.value));
  }
  function dialog(title,html,mode){
    calendar=null;const opened=editor={mode};el('ex-submit').disabled=false;
    const modal=el('ex-dialog');modal.dataset.mode=mode;expected=JSON.stringify(current()?.ledger||null);
    modal.querySelector('.tr-confirm')?.remove();el('ex-dialog-title').textContent=title;
    el('ex-form-content').innerHTML=html;el('ex-error').textContent='';el('ex-submit').hidden=false;
    el('ex-submit').textContent='保存';if(!modal.open)modal.showModal();
    // Callers fill generated controls immediately after creating the dialog.
    if(guardedModes.has(mode))queueMicrotask(()=>{if(window.document&&modal.isConnected&&editor===opened){opened.initialRate=el('ex-entry-rate')?.value;opened.baseline=formSnapshot();}});
  }
  function hasDraft(){return guardedModes.has(editor?.mode)&&editor.baseline!==undefined&&formSnapshot()!==editor.baseline;}
  // Buttons can change a bill without a native input event. Offline access and
  // dismiss confirmation must both inspect the same editing session.
  el('ex-form').hasTravelDraft=hasDraft;
  async function dismissEditor(anchor){
    const modal=el('ex-dialog'),opened=editor;
    if(hasDraft()&&window.TravelMotion){
      if(opened.confirming){modal.querySelector('[data-tr-cancel]')?.focus();return;}
      opened.confirming=true;
      const discard=await window.TravelMotion.ask(anchor,'这次修改还没保存。','放弃修改');
      opened.confirming=false;
      if(!discard||editor!==opened||!modal.open)return;
    }
    modal.close();
  }
  el('ex-dialog').addEventListener('cancel',event=>{
    if(!hasDraft()||!window.TravelMotion)return;
    event.preventDefault();dismissEditor(el('ex-dialog').querySelector('.ex-dialog-head [data-action="close"]'));
  },true);
  function personOptions(selected){return ledger().people.map(p=>option(p.id,p.name+(p.id===ledger().selfId&&p.name!=='我'?'（我）':''),selected)).join('');}
  // Keep date/dateEnd and createdAt in the existing model; this is only a date-picker UI.
  let calendar=null;
  const dateValue=(year,month,day)=>`${String(year).padStart(4,'0')}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  const dateParts=value=>(value||today()).split('-').map(Number);
  const dateLabel=value=>value?value.replaceAll('-',' / '):'选择日期';
  function expenseDates(e,isRefund){return `<section id="ex-expense-dates" class="ex-expense-dates" aria-label="${isRefund?'退款发生时间':'费用发生时间'}"><div class="ex-section-head"><strong>${isRefund?'退款发生时间':'费用发生时间'}</strong><span id="ex-date-summary" class="ex-muted"></span></div><div class="ex-date-controls">${isRefund?'':`<div class="ex-date-mode" role="group" aria-label="费用发生时间范围">${button('单日','date-mode','data-mode="single"')}${button('多日','date-mode','data-mode="range"')}</div><select id="ex-entry-allocation" hidden aria-hidden="true">${option('single','单日',e.dateEnd?'range':'single')}${option('range','多日',e.dateEnd?'range':'single')}</select>`}<div class="ex-date-values"><input id="ex-entry-date" type="hidden" value="${esc(e.date)}">${button('','date-open','id="ex-date-start-button" data-target="ex-entry-date" aria-expanded="false" aria-controls="ex-calendar"','ex-date-value')}<span id="ex-date-separator" hidden>—</span>${isRefund?'':`<span id="ex-date-end-label" hidden><input id="ex-entry-date-end" type="hidden" value="${esc(e.dateEnd||'')}">${button('','date-open','id="ex-date-end-button" data-target="ex-entry-date-end" aria-expanded="false" aria-controls="ex-calendar"','ex-date-value')}</span>`}</div></div><div id="ex-calendar" class="ex-calendar" hidden role="group" aria-label="选择费用日期"></div><p class="ex-date-note ex-muted"></p></section>`;}
  function syncExpenseDates(){
    if(!el('ex-expense-dates'))return;
    const multi=el('ex-entry-allocation')?.value==='range',start=el('ex-entry-date').value,end=el('ex-entry-date-end')?.value;
    el('ex-date-start-button').textContent=dateLabel(start);el('ex-date-start-button').setAttribute('aria-label',(multi?'开始日期':'发生日期')+'：'+dateLabel(start));
    if(el('ex-date-end-label')){el('ex-date-end-label').hidden=!multi;el('ex-entry-date-end').disabled=!multi;el('ex-entry-date-end').min=start;el('ex-date-end-button').textContent=dateLabel(end);el('ex-date-end-button').setAttribute('aria-label','结束日期：'+dateLabel(end));}
    el('ex-date-separator').hidden=!multi;
    root.querySelectorAll('[data-action="date-mode"]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.mode==='range')===multi)));
    let summary=multi?'选择起止日期':'单日发生';
    if(multi&&start&&end){try{summary='共 '+core.entryDates({date:start,dateEnd:end}).length+' 天';}catch{summary='请重新选择结束日期';}}
    el('ex-date-summary').textContent=summary;
    const note=el('ex-expense-dates').querySelector('.ex-date-note');note.textContent=multi?'费用按所选天数平摊，包含开始和结束当天。':'';note.hidden=!multi;
  }
  function closeCalendar(focus=true){
    const target=calendar?.target;calendar=null;if(el('ex-calendar'))el('ex-calendar').hidden=true;
    root.querySelectorAll('[data-action="date-open"]').forEach(b=>b.setAttribute('aria-expanded','false'));
    if(focus&&target)root.querySelector('[data-target="'+target+'"]')?.focus({preventScroll:true});
  }
  function openCalendar(target){
    const [year,month]=dateParts(el(target).value||el('ex-entry-date').value);
    calendar={target,year,month:month-1};renderCalendar(true);el('ex-calendar').scrollIntoView?.({block:'nearest'});
  }
  function dateAllowed(value){
    if(calendar?.target!=='ex-entry-date-end')return true;
    const start=el('ex-entry-date').value;if(!start)return false;
    const diff=(Date.parse(value+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000;
    return diff>=0&&diff<366;
  }
  function renderCalendar(focus=false,focusDate=''){
    if(!calendar)return;
    const {year,month,target}=calendar,chosen=el(target).value,start=el('ex-entry-date').value,end=el('ex-entry-date-end')?.value,multi=el('ex-entry-allocation')?.value==='range';
    const first=new Date(dateValue(year,month,1)+'T00:00:00Z'),offset=(first.getUTCDay()+6)%7,last=new Date(first);last.setUTCMonth(month+1,0);const count=last.getUTCDate();
    const days=Array.from({length:count},(_,i)=>dateValue(year,month,i+1)),firstEnabled=days.find(dateAllowed),active=days.includes(focusDate)&&dateAllowed(focusDate)?focusDate:days.includes(chosen)&&dateAllowed(chosen)?chosen:firstEnabled;
    const route=routeBySlug(current()?.sourceRoute||routeSlug),tripStart=route?core.journeyDays(route)[0]?.date:'';
    const years=Array.from({length:201},(_,i)=>year-100+i).filter(y=>y>0&&y<=9999);
    el('ex-calendar').hidden=false;root.querySelectorAll('[data-action="date-open"]').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.target===target)));
    el('ex-calendar').innerHTML=`<div class="ex-calendar-head">${button('‹','calendar-month','data-step="-1" aria-label="上个月"')}<div><label class="ex-sr-only" for="ex-calendar-year">年份</label><select id="ex-calendar-year">${years.map(y=>option(String(y),y+'年',String(year))).join('')}</select><label class="ex-sr-only" for="ex-calendar-month">月份</label><select id="ex-calendar-month">${Array.from({length:12},(_,i)=>option(String(i),(i+1)+'月',String(month))).join('')}</select></div>${button('›','calendar-month','data-step="1" aria-label="下个月"')}</div><p class="ex-calendar-hint" aria-live="polite">${multi?(target==='ex-entry-date'?'选择开始日期':'选择结束日期 · 最多 366 天'):'选择发生日期'}</p><div class="ex-calendar-week" aria-hidden="true">${['一','二','三','四','五','六','日'].map(d=>'<span>'+d+'</span>').join('')}</div><div class="ex-calendar-days" role="group" aria-label="${year}年${month+1}月">${'<span aria-hidden="true"></span>'.repeat(offset)}${days.map((date,i)=>button(String(i+1),'calendar-day',`data-date="${date}" aria-label="${date}" aria-pressed="${date===chosen}" ${date===today()?'aria-current="date"':''} tabindex="${date===active?'0':'-1'}" ${dateAllowed(date)?'':'disabled'}`,`${multi&&start&&end&&date>=start&&date<=end?'ex-in-range':''} ${date===chosen?'ex-selected-date':''}`)).join('')}</div><div class="ex-calendar-footer">${button('今天','calendar-today',dateAllowed(today())?'':'disabled')}${tripStart?button('行程开始日','calendar-trip',`data-date="${esc(tripStart)}" ${dateAllowed(tripStart)?'':'disabled'}`):''}${button('收起','calendar-close')}</div>`;
    if(focus)el('ex-calendar').querySelector('[data-date="'+active+'"]')?.focus({preventScroll:true});
  }
  function chooseDate(value){
    if(!calendar||!dateAllowed(value))return;
    const target=calendar.target;el(target).value=value;
    const multi=el('ex-entry-allocation')?.value==='range';
    if(target==='ex-entry-date'&&multi&&el('ex-entry-date-end').value){try{core.entryDates({date:value,dateEnd:el('ex-entry-date-end').value});}catch{el('ex-entry-date-end').value='';}}
    el(target).dispatchEvent(new Event('change',{bubbles:true}));
    if(target==='ex-entry-date'&&multi)openCalendar('ex-entry-date-end');else closeCalendar();
  }
  function moveCalendarMonth(step){
    const next=new Date(dateValue(calendar.year,calendar.month,1)+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+step);
    if(next.getUTCFullYear()<1||next.getUTCFullYear()>9999)return;
    calendar.year=next.getUTCFullYear();calendar.month=next.getUTCMonth();if(window.TravelMotion)window.TravelMotion.swapPanel(el('ex-calendar'),renderCalendar);else renderCalendar();
  }

  const purposeCategory=category=>({'交通':'交通/加油','活动门票':'门票活动'}[category]||category);
  function chooseCategory(category){el('ex-entry-category').value=category;purposeGroup=purposeCategory(category);purposeExpanded=false;renderPurposeGrid();}
  function purposePicker(){return `<section class="ex-purpose-picker" aria-label="常用用途"><div class="ex-section-head"><strong>常用用途</strong><span id="ex-purpose-category-status" class="ex-muted" aria-live="polite"></span></div><div class="ex-purpose-categories" role="group" aria-label="分类与常用用途">${button('全部','purpose-group','data-group="" aria-pressed="true"')}${core.NEW_CATEGORIES.map(c=>button(c,'purpose-group',`data-group="${c}" aria-pressed="false"`)).join('')}</div><div id="ex-purpose-grid" class="ex-purpose-grid"></div><button type="button" id="ex-purpose-more" class="ex-button ex-purpose-more" data-action="purpose-expand" aria-expanded="false"></button><details id="ex-purpose-manager"><summary>管理常用用途<span class="ex-purpose-chevron" aria-hidden="true">⌄</span></summary><div class="ex-purpose-editor"><p class="ex-muted ex-purpose-help">点用途修改名称或分类，已有账目不受影响。</p><div id="ex-purpose-rows"></div><div class="ex-purpose-toolbar">${button('＋ 新增用途','purpose-add')}${button('取消','purpose-cancel')}${button('保存用途','purpose-save','','ex-primary')}</div></div><p id="ex-purpose-status" class="ex-muted" role="status" aria-live="polite"></p></details></section>`;}
  function renderPurposeGrid(){
    if(!el('ex-purpose-grid'))return;
    const saved=core.purposes(ledger()),presets=['加油','超市','停车','洗车'].filter(title=>!saved.some(p=>p.title===title)).map(title=>({title,category:title==='超市'?'超市':'交通/加油',template:true}));
    const items=[...saved,...presets].filter(p=>!purposeGroup||purposeCategory(p.category)===purposeGroup),visible=purposeExpanded?items:items.slice(0,8);
    el('ex-purpose-grid').innerHTML=visible.length?visible.map(p=>button(`<span class="ex-purpose-icon" aria-hidden="true">${purposeSymbol(p.title,p.category)}</span><span>${esc(p.title)}</span>`,p.template?'quick-template':'purpose-use',`${p.template?'data-template="'+esc(p.title)+'"':'data-id="'+esc(p.id)+'"'} aria-pressed="false"`,'ex-purpose-option')).join(''):'<p class="ex-muted">已选择此分类，补充说明可写在备注里。</p>';
    el('ex-purpose-more').hidden=items.length<=8;el('ex-purpose-more').textContent=purposeExpanded?'收起用途':'展开全部用途（'+items.length+'）';el('ex-purpose-more').setAttribute('aria-expanded',String(purposeExpanded));
    root.querySelectorAll('[data-action="purpose-group"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.group===purposeGroup)));highlightPurpose();
  }
  function highlightPurpose(){if(!el('ex-purpose-grid'))return;el('ex-purpose-category-status').textContent=el('ex-entry-title').value.trim()?'已选：'+el('ex-entry-title').value:'选择用途或分类';const items=core.purposes(ledger());root.querySelectorAll('[data-action="purpose-use"]').forEach(b=>{const p=items.find(p=>p.id===b.dataset.id);b.setAttribute('aria-pressed',String(p?.title===el('ex-entry-title').value&&p?.category===el('ex-entry-category').value));});highlightTemplates();}
  function highlightTemplates(){root.querySelectorAll('[data-action="quick-template"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.template===el('ex-entry-title').value&&(b.dataset.template==='超市'?'超市':'交通/加油')===el('ex-entry-category').value)));}
  function renderPurposeRows(){
    const groups=new Map();
    for(const p of purposeDraft){const category=purposeCategory(p.category);if(!groups.has(category))groups.set(category,[]);groups.get(category).push(p);}
    el('ex-purpose-rows').innerHTML=[...groups].map(([category,items])=>`<section class="ex-purpose-manage-group"><h3>${esc(category)}<small>${items.length}</small></h3><div class="ex-purpose-manage-items">${items.map(p=>{
      const editing=purposeEditId===p.id;
      return `<div class="ex-purpose-item ${editing?'is-editing':''}">${button(`<span>${esc(p.title||'新用途')}</span>${lineIcon('<path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/>')}`,'purpose-edit',`data-id="${p.id}" aria-expanded="${editing}" aria-controls="purpose-edit-${p.id}"`,'ex-purpose-chip')}<div class="ex-purpose-inline" id="purpose-edit-${p.id}" ${editing?'':'hidden'}><div class="ex-purpose-inline-fields"><label>用途名称<input data-purpose-title="${p.id}" value="${esc(p.title)}" maxlength="40" placeholder="例如：酒店"></label><label>所属分类<select data-purpose-category="${p.id}">${core.CATEGORIES.map(c=>option(c,c,p.category)).join('')}</select></label></div><div class="ex-purpose-inline-actions">${button('删除用途','purpose-remove',`data-id="${p.id}" aria-label="删除${esc(p.title||'新用途')}选项"`,'ex-danger')}${button('完成编辑','purpose-done',`data-id="${p.id}"`)}</div></div></div>`;
    }).join('')}</div></section>`).join('')||'<p class="ex-muted ex-purpose-empty">还没有常用用途，点下方新增。</p>';
  }
  function capturePurposes(){purposeDraft=purposeDraft.map(p=>({...p,title:root.querySelector('[data-purpose-title="'+p.id+'"]').value.trim(),category:root.querySelector('[data-purpose-category="'+p.id+'"]').value}));}
  function entryDialog(entry=null,refundOriginal=null){
    purposeGroup='';purposeExpanded=false;purposeEditId='';purposeDraft=core.purposes(ledger());
    const data=ledger();const original=refundOriginal||(entry?.type==='refund'?data.entries.find(e=>e.id===entry.originalId):null);const isRefund=!!original;
    const e=entry?core.normalizeEntry(entry):{id:uid(),title:isRefund?original.title+'退款':'',type:isRefund?'refund':'expense',status:'paid',category:original?.category||'其他',currency:original?.currency||'CNY',amountMinor:0,rateMicros:original?.rateMicros||1000000,baseCents:0,baseMode:'rate',payerId:original?.payerId||data.selfId,date:today(),day:null,shares:core.equalShares(0,data.people.map(p=>p.id)),...(original?{originalId:original.id}:{})};
    const equal=e.type==='expense'&&JSON.stringify(core.equalShares(e.baseCents,e.shares.map(p=>p.personId)))===JSON.stringify(e.shares);
    const splitMode=e.splitMode&&e.splitMode!=='legacy'?e.splitMode:(equal||!entry?'equal':'custom');
    dialog(isRefund?'记录退款':entry?'修改这笔费用':'记一笔',`<div class="ex-entry-layout ${isRefund?'ex-entry-refund':''}">${isRefund?'':purposePicker()}<div class="ex-entry-fields"><input id="ex-entry-title" type="hidden" value="${esc(e.title)}"><div class="ex-form-grid">${isRefund?`<label>分类<select id="ex-entry-category" disabled>${option(e.category,e.category,e.category)}</select></label>`:`<input type="hidden" id="ex-entry-category" value="${esc(e.category)}">`}<label class="ex-amount-field">金额<input id="ex-entry-amount" required inputmode="decimal" value="${e.amountMinor?(e.amountMinor/10**core.CURRENCIES[e.currency]).toFixed(core.CURRENCIES[e.currency]):''}" placeholder="0.00"></label><label>币种<select id="ex-entry-currency">${Object.keys(core.CURRENCIES).map(c=>option(c,c,e.currency)).join('')}</select></label></div><div id="ex-fx" class="ex-inset" ${e.currency==='CNY'?'hidden':''}><label id="ex-rate-label">1 外币等于多少人民币<input id="ex-entry-rate" data-fx-eligible="${!entry&&!isRefund}" inputmode="decimal" value="${e.rateMicros/1000000}"></label><label>实际人民币${isRefund?'退款':'扣款'}（可选，优先采用）<input id="ex-entry-actual" inputmode="decimal" value="${e.baseMode==='actual'?(e.baseCents/100).toFixed(2):''}" placeholder="未填时按本笔汇率折算"></label><p class="ex-muted">已有人民币账单？填实际金额即可。</p></div><p id="ex-converted" class="ex-converted ex-muted" aria-live="polite" hidden></p><div class="ex-form-grid"><label>${isRefund?'退款收款人':'谁付的钱'}<select id="ex-entry-payer" ${isRefund?'disabled':''}>${personOptions(e.payerId)}</select></label></div>${expenseDates(e,isRefund)}${isRefund?'<p class="ex-inset">关联 '+esc(original.title)+'，已退 '+money(core.summary(data).refunds[original.id]||0)+'。退款按原来的分摊比例退回，收款人沿用原付款人。退款计入所选归属日期，不自动重分摊原支出的日期。</p>':`<fieldset><legend>参与人</legend><div class="ex-actions">${button('只算我的','only-self')}${button('所有人均摊','all-people')}</div><details class="ex-advanced"><summary>高级：分摊方式与多人付款</summary><label>分摊方式<select id="ex-split-mode">${[["equal","均分"],["shares","按份数"],["custom","按金额（人民币）"],["percent","按比例（合计100%）"]].map(([v,label])=>option(v,label,splitMode)).join('')}</select></label><label class="ex-check"><input type="checkbox" id="ex-multiple-payers" ${e.payers?.length>1?'checked':''}>多人付款（人民币）</label><div id="ex-payers">${data.people.map(p=>`<label>${esc(p.name)}已付<input data-payer-amount="${p.id}" inputmode="decimal" value="${((e.payers?.find(x=>x.member===p.id)?.amount||0)/100).toFixed(2)}"></label>`).join('')}</div></details><div id="ex-shares">${data.people.map(p=>{const share=e.shares.find(s=>s.personId===p.id);return `<div class="ex-share-row"><label class="ex-check ex-avatar-choice"><input type="checkbox" data-person="${p.id}" ${share?'checked':''}>${esc(p.name)}</label><input aria-label="${esc(p.name)}分摊金额" data-share="${p.id}" inputmode="decimal" value="${['shares','percent'].includes(splitMode)?((e.splitValues?.[p.id]||0)/1000000):share?(share.cents/100).toFixed(2):'0.00'}"></div>`;}).join('')}</div><p id="ex-split-hint" class="ex-muted" aria-live="polite"></p></fieldset><div id="ex-allocation-preview" aria-live="polite"></div><label>备注（可选）<textarea id="ex-entry-note" rows="2" maxlength="2000">${esc(e.note||'')}</textarea></label>`}</div></div>`, 'entry');
    if(entry&&!isRefund)purposeGroup=purposeCategory(e.category);editor.entry=clone(e);editor.original=original;editor.isNew=!entry&&!isRefund;editor.currencyManual=false;quickForm(e,isRefund);updateCalculation();if(!isRefund){renderPurposeGrid();renderPurposeRows();}if(entry||isRefund)el('ex-entry-amount').focus({preventScroll:true});else root.querySelector('[data-action="purpose-use"]')?.focus({preventScroll:true});el('ex-dialog').scrollTop=0;
  }
  function quickForm(e,isRefund){
    if(!isRefund){
      const fields=root.querySelector('.ex-entry-fields'),layout=root.querySelector('.ex-entry-layout');
      // Purpose shortcuts stay first in the layout: one tap fills the title and moves focus to the amount below.
      const quick=document.createElement('section');quick.className='ex-quick';
      const amountRow=document.createElement('div');amountRow.className='ex-quick-amount';amountRow.append(el('ex-entry-amount').closest('label'),el('ex-entry-currency').closest('label'));quick.append(amountRow,el('ex-converted'),el('ex-fx'));
      const payer=el('ex-entry-payer').closest('label');quick.append(payer);
      const keeper=e.fromPool?e.payerId:ledger().poolKeeperId;
      if(keeper){const pool=new Option('公款 · '+name(keeper)+'保管','');pool.dataset.pool='true';payer.querySelector('select').add(pool);if(e.fromPool)pool.selected=true;}
      const participants=el('ex-shares').closest('fieldset');participants.insertBefore(el('ex-shares'),participants.querySelector('.ex-advanced'));participants.insertBefore(el('ex-split-hint'),participants.querySelector('.ex-advanced'));quick.append(participants);
      quick.append(el('ex-expense-dates'),el('ex-allocation-preview'),el('ex-entry-note').closest('label'));fields.prepend(quick);
      if(editor.isNew){const currency=core.currencyForDate(routes,e.date);el('ex-entry-currency').value=currency;el('ex-entry-rate').value=currency==='CNY'?'1':'';}
      layout.classList.add('ex-quick-layout');if(e.fromPool)el('ex-multiple-payers').disabled=true;
    }
  }
  function amount(){
    const currency=el('ex-entry-currency').value, digits=core.CURRENCIES[currency];
    const amountMinor=core.decimal(el('ex-entry-amount').value,digits);
    const actual=currency!=='CNY' && el('ex-entry-actual').value.trim();
    const rate=el('ex-entry-rate').value.trim();
    if(actual){
      const baseCents=core.decimal(actual);
      if(!amountMinor||!baseCents)throw new Error('原币金额和实际人民币金额都要大于 0');
      // Keep explicitly entered or historical rates. When only a bank charge is known,
      // use the implied rate, rounded to the six decimal places stored in the ledger.
      const numerator=BigInt(baseCents)*10n**BigInt(digits)*10000n;
      const rateMicros=rate?core.decimal(rate,6):Number((numerator+BigInt(Math.floor(amountMinor/2)))/BigInt(amountMinor));
      if(!rateMicros||rateMicros>core.MAX)throw new Error('请核对原币金额和实际人民币金额');
      return {currency,amountMinor,rateMicros,baseMode:'actual',baseCents};
    }
    const rateMicros=currency==='CNY'?1000000:core.decimal(rate,6);
    return {currency,amountMinor,rateMicros,baseMode:'rate',baseCents:core.converted(amountMinor,currency,rateMicros)};
  }
  function updateCalculation(){if(editor?.mode!=='entry')return;const currency=el('ex-entry-currency').value;el('ex-fx').hidden=currency==='CNY';el('ex-entry-rate').required=currency!=='CNY'&&!el('ex-entry-actual').value.trim();el('ex-rate-label').firstChild.textContent='1 '+currency+' 等于多少人民币';let cents=0,hasAmount=false;try{cents=amount().baseCents;hasAmount=cents>0;}catch{}el('ex-converted').hidden=currency==='CNY'||!hasAmount;if(hasAmount)displayNumber(el('ex-converted'),cents,value=>'≈ '+money(value));else el('ex-converted').textContent='';
    syncExpenseDates();if(editor.original)return;const multi=el('ex-entry-allocation').value==='range';const selected=[...root.querySelectorAll('[data-person]:checked')].map(n=>n.dataset.person);const mode=el('ex-split-mode').value,custom=mode!=='equal';const shares=selected.length?core.equalShares(cents,selected):[];el('ex-payers').hidden=!el('ex-multiple-payers').checked;
    root.querySelectorAll('[data-share]').forEach(input=>{const checked=selected.includes(input.dataset.share);input.disabled=!custom||!checked;input.hidden=!custom;if(!custom)input.value=((shares.find(s=>s.personId===input.dataset.share)?.cents||0)/100).toFixed(2);});
    if(custom){try{const parts=readSplit(cents),sum=parts.reduce((n,p)=>n+p.cents,0);el('ex-split-hint').textContent='已分摊 '+money(sum)+' / '+money(cents)+' · '+parts.map(p=>name(p.personId)+' '+money(p.cents)).join('，');}catch{el('ex-split-hint').textContent='请填写各人分摊金额';}}
    else if(hasAmount && shares.length && shares.every(p=>p.cents===shares[0].cents))displayNumber(el('ex-split-hint'),shares[0].cents,v=>'每人 '+money(v));
    else el('ex-split-hint').textContent=!selected.length?'请选择参与人':!hasAmount?selected.length+' 人参与':shares.every(p=>p.cents===shares[0].cents)?'每人 '+money(shares[0].cents):shares.map(p=>name(p.personId)+' '+money(p.cents)).join('，');
    el('ex-allocation-preview').replaceChildren();
    if(multi&&(!el('ex-entry-date').value||!el('ex-entry-date-end').value)){el('ex-allocation-preview').textContent='选择起止日期后，可预览每天的费用。';return;}
    if(multi){try{const parts=readSplit(cents);const entry={type:'expense',date:el('ex-entry-date').value,dateEnd:el('ex-entry-date-end').value,shares:parts};editor.allocationEntry=entry;const days=core.entryDates(entry);if(!cents||!parts.length||parts.reduce((n,s)=>n+s.cents,0)!==cents)throw new Error('填写金额并完成同行人分摊后，可预览每天的费用。');el('ex-allocation-preview').innerHTML='<p class="ex-muted">共 '+days.length+' 天 · 整笔 '+money(cents)+'，仅计入总账一次。各人的全笔金额再均摊到每天，零头自动分配。</p>'+allocationTable(entry,days);}catch(error){el('ex-allocation-preview').textContent=error.message;}}

  }
  function readSplit(cents){const selected=[...root.querySelectorAll('[data-person]:checked')].map(n=>n.dataset.person),mode=el('ex-split-mode').value;
    const values=Object.fromEntries(selected.map(id=>[id,mode==='equal'?0:core.decimal(root.querySelector('[data-share="'+id+'"]').value,['shares','percent'].includes(mode)?6:2)]));
    return core.split(cents,selected,mode,values,ledger().people.map(p=>p.id));
  }
  function settings(){settingsDraft=clone(ledger());dialog('成员管理',`<fieldset><legend>同行人</legend><div id="ex-people-settings"></div>${button('＋ 添加同行人','add-person')}<p class="ex-muted">添加姓名即可，无需同行人注册。勾选自己，用于个人花费统计。</p></fieldset>`,'settings');renderPeople();}
  function budgets(){const data=ledger();dialog('预算',`<p class="ex-muted">预算包含机票等全部消费；留空表示不设置。</p><fieldset><legend>每位成员的预算</legend><p class="ex-muted">修改后的成员预算会与同行人共享，原有私有预算不会自动公开。</p><div class="ex-form-grid">${data.people.map(p=>{const budget=core.memberBudget(data,p.id);return `<label>${esc(p.name)}（人民币）<input ${p.id===data.selfId?'id="ex-personal-budget"':''} data-member-budget="${esc(p.id)}" inputmode="decimal" placeholder="未设置" value="${budget===null?'':core.fixed(budget)}"></label>`;}).join('')}</div></fieldset><details class="ex-advanced"><summary>团队与分类预算</summary><div class="ex-form-grid"><label>全员总预算（人民币）<input id="ex-budget" inputmode="decimal" value="${data.budgetCents===null?'':core.fixed(data.budgetCents)}"></label>${core.CATEGORIES.filter(c=>core.NEW_CATEGORIES.includes(c)||data.categoryBudgets?.[c]!==undefined||core.summary(data).categories[c]).map(c=>`<label>${esc(c)}（人民币）<input data-category-budget="${esc(c)}" inputmode="decimal" value="${data.categoryBudgets?.[c]===undefined?'':core.fixed(data.categoryBudgets[c])}"></label>`).join('')}</div></details>`,'budgets');}
  function enhancements(data,s){const pool=core.poolSummary(data);return `<section class="ex-pool"><div><strong>公款余额 ${money(pool.balance)}</strong><small>${data.poolKeeperId?'保管人 '+esc(name(data.poolKeeperId)):'尚未指定保管人'} · 充值 ${money(pool.topups)} − 净支出 ${money(pool.spent)}</small></div>${button(data.poolKeeperId?'公款充值':'设置公款','pool-topup')}</section><details class="ex-panel ex-budget-section"><summary>预算</summary>${button('设置预算','budgets')}${budgetLine('全员预算',data.budgetCents,s.paid,s.forecast)}${budgetLine('我的预算',core.memberBudget(data,data.selfId),s.people[data.selfId].owed,s.people[data.selfId].owed+s.people[data.selfId].planned)}<div class="ex-category-budgets">${Object.entries(data.categoryBudgets||{}).map(([c,b])=>`<div class="ex-budget ${s.categories[c]>b?'ex-over-budget':''}"><strong>${esc(c)}</strong><span>${money(s.categories[c])} / ${money(b)}</span><progress max="${b||1}" value="${Math.min(s.categories[c],b||1)}"></progress>${s.categories[c]>b?'<small>超出 '+money(s.categories[c]-b)+'</small>':''}</div>`).join('')}</div></details>`;}
  function poolKeeper(){const data=ledger(),balance=core.poolSummary(data).balance;dialog('公款保管人',`<label>实际持有公款的成员<select id="ex-pool-keeper">${personOptions(data.poolKeeperId||data.selfId)}</select></label><p class="ex-muted">${data.poolKeeperId&&balance>0?'更换时会记录 '+money(balance)+' 的公款交接。请仅在实际交接后保存。':'保管人仍是普通成员，公款消费沿用同一套分摊结算。'}</p>`,'pool-keeper');}
  function poolTopup(){if(!ledger().poolKeeperId)return poolKeeper();dialog('公款充值',`<label>充值成员<select id="ex-topup-from">${personOptions(ledger().selfId)}</select></label><label>人民币金额<input id="ex-topup-amount" inputmode="decimal" required></label><label>日期<input id="ex-topup-date" type="date" required value="${today()}"></label><p>实际转给 ${esc(name(ledger().poolKeeperId))}；保管人本人充值表示投入自己的资金。</p>`,'pool-topup');}
  function loadReceiptIds(){if(!receipts)return;const scope=receiptScope();if(receiptScopeLoaded===scope)return;receiptScopeLoaded=scope;receiptIds=new Set();receipts.list(scope).then(ids=>{if(receiptScopeLoaded!==scope)return;receiptIds=new Set(ids);if(recordId)render();}).catch(()=>{});}
  function downloadCsv(kind){const csv=core.exportCsv(ledger(),routeBySlug(current().sourceRoute));const url=URL.createObjectURL(new Blob([csv[kind]],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='旅行账本-'+(kind==='detail'?'流水':'每人汇总')+'-'+today()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function renderPeople(){el('ex-people-settings').innerHTML=settingsDraft.people.map(p=>`<div class="ex-person-row"><label class="ex-check"><input type="radio" name="ex-self" value="${p.id}" ${p.id===settingsDraft.selfId?'checked':''}>是我</label><input data-name="${p.id}" aria-label="同行人姓名" value="${esc(p.name)}" maxlength="40" required>${button('移除','remove-person',`data-id="${p.id}"`)}</div>`).join('');}
  function capturePeople(){settingsDraft.people.forEach(p=>p.name=root.querySelector('[data-name="'+p.id+'"]').value.trim());settingsDraft.selfId=root.querySelector('[name="ex-self"]:checked')?.value||settingsDraft.selfId;}
  function transfer(from=ledger().selfId,to=ledger().people.find(p=>p.id!==from)?.id,cents=0){if(ledger().people.length<2){notice('添加同行人后才能记录结算转账');return;}dialog('记录已完成的转账',`<p class="ex-muted">填写实际已经转过的钱。保存后更新未结金额。</p><div class="ex-form-grid"><label>谁转出<select id="ex-transfer-from">${personOptions(from)}</select></label><label>谁收到<select id="ex-transfer-to">${personOptions(to)}</select></label><label>人民币金额<input id="ex-transfer-amount" inputmode="decimal" required value="${cents?(cents/100).toFixed(2):''}"></label><label>转账日期<input id="ex-transfer-date" type="date" value="${today()}"></label></div>`,'transfer');}
  function exportStatement(){dialog('导出结算单',`<label class="ex-check"><input type="checkbox" id="ex-include-personal">同时包含各人的个人消费明细</label><p class="ex-muted">默认只导出共同费用和代付。复制或下载不会自动公开账本。</p><textarea id="ex-share-preview" aria-label="结算单预览" readonly rows="18"></textarea><div class="ex-actions">${button('复制结算单','copy-share')}${button('下载文本','download-share')}</div>`,'share');el('ex-submit').hidden=true;updateShare();}
  async function share(){
    if(!shared?.user){notice('请先登录，再邀请同行人加入账本');el('account-open')?.click();return;}
    if(current()?.shared&&!current().shared.owner){notice('你已加入这个账本，新的邀请码请向创建者获取');return;}
    dialog('邀请同行人',`<p class="ex-muted">加入后可查看全部账目并一起记账。</p><div id="ex-invite-code" class="ex-invite-code" role="status">正在生成…</div><p id="ex-invite-note" class="ex-muted"></p><div class="ex-actions">${button('重试','retry-invite','hidden')}${button('复制邀请码','copy-code','disabled')}${button('复制邀请链接','copy-invite-link','disabled')}${button('换一个码','reset-code','disabled')}${button('导出结算单','export-statement')}</div>`,'invite');el('ex-submit').hidden=true;
    const opened=editor,source=current();
    try{const record=await shared.share(source);if(editor!==opened||!el('ex-dialog').open)return;recordId=record.id;syncUrl();render();const invite=await shared.invite(record.id);if(editor!==opened)return;showCode(invite);}catch(error){if(editor===opened){el('ex-invite-code').textContent='暂未生成';root.querySelector('[data-action="retry-invite"]').hidden=false;el('ex-error').textContent=error.message;}}
  }
  function showCode(invite){el('ex-invite-code').textContent=invite.code;el('ex-invite-note').textContent=Number.isFinite(invite.expiresAt)?new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(invite.expiresAt)+' 前有效':'7 天内有效';root.querySelector('[data-action="copy-code"]').disabled=false;root.querySelector('[data-action="copy-invite-link"]').disabled=false;root.querySelector('[data-action="reset-code"]').disabled=false;}
  let requestedJoin=new URLSearchParams(location.search).get('join');
  function followInvitation() {
    if(!shared?.user || !/^\d{6}$/.test(requestedJoin||''))return;
    const code=requestedJoin;requestedJoin=null;
    joinDialog();el('ex-join-code').value=code;el('ex-form').requestSubmit();
    const url=new URL(location.href);url.searchParams.delete('join');history.replaceState(null,'',url);
  }
  window.addEventListener('travel-account-state',followInvitation);
  window.addEventListener('travel-records-change',()=>queueMicrotask(followInvitation));
  function joinDialog(){if(!shared?.user){notice('请先登录，再输入邀请码加入账本');el('account-open')?.click();return;}dialog('加入账本','<label>6 位邀请码<input id="ex-join-code" class="ex-code-input" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required placeholder="000000"></label>','join');el('ex-submit').textContent='下一步';el('ex-join-code').focus();}
  function updateShare(){el('ex-share-preview').value=core.shareText(ledger(),current().title,el('ex-include-personal').checked);}
  function createDialog(){recordId=null;el("ex-rename").hidden=true;root.hidden=false;document.getElementById('travel-directions').hidden=true;el('ex-title').textContent='新旅行账本';el('ex-context').textContent='';el('ex-content').replaceChildren();dialog('新建旅行账本','<label>这趟旅行叫什么？<input id="ex-new-title" required maxlength="100" placeholder="例如：冰岛七日之旅"></label><p class="ex-muted">任何目的地都可以先记账，不必先完成行程规划。</p>','new');if(routeSlug)el('ex-new-title').value=routeBySlug(routeSlug).title;}
  root.addEventListener('click',async event=>{const b=event.target.closest('[data-action]');if(!b)return;try{
    const action=b.dataset.action;
    if(action==='date-mode'){el('ex-entry-allocation').value=b.dataset.mode;closeCalendar(false);updateCalculation();if(b.dataset.mode==='range'&&!el('ex-entry-date-end').value)openCalendar('ex-entry-date');return;}
    if(action==='date-open'){if(calendar?.target===b.dataset.target)closeCalendar();else openCalendar(b.dataset.target);return;}
    if(action==='calendar-month'){moveCalendarMonth(Number(b.dataset.step));return;}
    if(action==='calendar-close'){closeCalendar();return;}
    if(action==='calendar-day'||action==='calendar-trip'){chooseDate(b.dataset.date);return;}
    if(action==='calendar-today'){chooseDate(today());return;}

    if(action==='download-conflicts'){const url=URL.createObjectURL(new Blob([JSON.stringify({title:current().title,conflicts:shared.conflictsFor(recordId)},null,2)],{type:'application/json;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='旅行账本-待核对修改.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
    if(action==='clear-conflicts'){if(await window.TravelMotion.ask(b,'确认已经核对并处理这些修改？清除后将移除这些本机副本，已同步的账目不会改变。')){shared.clearConflicts(recordId);render();}return;}
    if(action==='budgets')return budgets();
    if(action==='pool-keeper')return poolKeeper();if(action==='pool-topup')return poolTopup();
    if(action==='export-csv'){dialog('导出 Excel','<p>两个 UTF-8 BOM CSV：流水保留原币与分摊明细，汇总按当前每人余额计算。小票仅在本机，不导出图片。</p><div class="ex-actions">'+button('下载流水 CSV','csv-detail')+button('下载每人汇总 CSV','csv-summary')+'</div>','csv');el('ex-submit').hidden=true;return;}
    if(action==='csv-detail'||action==='csv-summary')return downloadCsv(action==='csv-detail'?'detail':'summary');
    if(action==='view-receipt'){const scope=receiptScope(),blob=await receipts.get(scope,b.dataset.id);if(scope!==receiptScope())return;if(!blob)throw new Error('这张小票已不在本机');if(receiptImageUrl)URL.revokeObjectURL(receiptImageUrl);receiptImageUrl=URL.createObjectURL(blob);dialog('小票 · 仅本机',`<img class="ex-receipt-image" src="${receiptImageUrl}" alt="本机小票">`,'receipt');el('ex-submit').hidden=true;return;}
    if(action==='quick-template'){el('ex-entry-title').value=b.dataset.template;chooseCategory(b.dataset.template==='超市'?'超市':'交通/加油');root.querySelectorAll('[data-person]').forEach(n=>n.checked=true);el('ex-split-mode').value='equal';updateCalculation();highlightPurpose();el('ex-entry-amount').focus();return;}
    if(action==='view'){
      if(tab==='overview')streamScroll=window.scrollY;
      const next=b.dataset.view;
      const update=()=>{
        tab=next;render();window.scrollTo({top:tab==='overview'?streamScroll:0});
        el('ex-balance').querySelector('[data-view="'+(tab==='overview'?'board':'overview')+'"]')?.focus({preventScroll:true});
      };
      if(window.TravelMotion)window.TravelMotion.swapPanel(el('ex-content'),update);else update();
      return;
    }
    if(action==='team-person'){boardPerson=b.dataset.personId;boardCategory='';boardPurpose='';tab='board';streamLimit=30;render();window.scrollTo({top:0});root.querySelector('[data-action="board-person"][data-person-id="'+boardPerson+'"]').focus({preventScroll:true});return;}
    if(action==='team-category'){teamCategory=b.dataset.category;teamPurpose='';streamLimit=30;render();el('ex-content').querySelector('[data-action="team-categories"]').focus();return;}
    if(action==='team-categories'){teamCategory='';teamPurpose='';streamLimit=30;render();el('ex-content').querySelector('[data-action="team-category"]')?.focus({preventScroll:true});return;}
    if(action==='team-purpose'){teamPurpose=b.dataset.purpose;streamLimit=30;const scroll=window.scrollY;render();[...root.querySelectorAll('[data-action="team-purpose"]')].find(n=>n.dataset.purpose===teamPurpose)?.focus({preventScroll:true});window.scrollTo({top:scroll});return;}
    if(action==='board-person'){boardPerson=b.dataset.personId;boardPurpose='';streamLimit=30;render();root.querySelector('[data-person-id="'+boardPerson+'"]').focus({preventScroll:true});return;}
    if(action==='board-category'){boardCategory=b.dataset.category;boardPurpose='';streamLimit=30;render();el('ex-content').querySelector('[data-action="board-categories"]').focus({preventScroll:true});return;}
    if(action==='board-categories'){boardCategory='';boardPurpose='';streamLimit=30;render();el('ex-content').querySelector('[data-action="board-category"]')?.focus({preventScroll:true});return;}
    if(action==='board-purpose'){boardPurpose=b.dataset.purpose;streamLimit=30;const scroll=window.scrollY;render();[...root.querySelectorAll('[data-action="board-purpose"]')].find(n=>n.dataset.purpose===boardPurpose)?.focus({preventScroll:true});window.scrollTo({top:scroll});return;}
    if(action==='more-entries'){streamLimit+=30;const scroll=window.scrollY;render();window.scrollTo({top:scroll});return;}
    if(action==='scope-filter'){scopeFilter=b.dataset.scope;streamLimit=30;if(window.TravelMotion)window.TravelMotion.swapPanel(el('ex-content'),render);else render();root.querySelector('[data-action="scope-filter"][data-scope="'+scopeFilter+'"]').focus({preventScroll:true});return;}
    if(action==='filter-choice'){
      const kind=b.dataset.kind,value=b.dataset.value,scroll=window.scrollY;
      const positions=[...root.querySelectorAll('.ex-filter-options')].map(n=>[n.id,n.scrollLeft]);
      if(kind==='person')personFilter=value;
      if(kind==='category'){categoryFilter=value;purposeFilter='';}
      if(kind==='purpose')purposeFilter=value;
      streamLimit=30;render();
      for(const [id,left] of positions)if(el(id))el(id).scrollLeft=left;
      const selected=[...el('ex-'+kind+'-filter').querySelectorAll('button')].find(n=>n.dataset.value===value);
      selected?.focus({preventScroll:true});window.scrollTo({top:scroll});return;
    }
    if(action==='toggle-filters'){filtersOpen=!filtersOpen;render();root.querySelector('[data-action="toggle-filters"]').focus({preventScroll:true});return;}
    if(action==='reset-filters'){personFilter='';categoryFilter='';purposeFilter='';streamLimit=30;render();root.querySelector('[data-action="toggle-filters"]').focus({preventScroll:true});return;}
    if(action==='join-ledger')return joinDialog();
    if(action==='export-statement')return exportStatement();
    if(action==='retry-invite')return share();
    if(action==='copy-code'){try{await navigator.clipboard.writeText(el('ex-invite-code').textContent);b.dataset.copied='true';el('ex-invite-note').textContent='邀请码已复制';}catch{el('ex-error').textContent='请选中上方 6 位数字复制';}return;}
    if(action==='copy-invite-link'){
      const link=new URL('/expenses/',location.origin);link.searchParams.set('join',el('ex-invite-code').textContent);
      try{await navigator.clipboard.writeText(link.href);b.dataset.copied='true';el('ex-invite-note').textContent='邀请链接已复制';}catch{el('ex-error').textContent=link.href;}return;
    }
    if(action==='reset-code'){
      const opened=editor;
      if(!await window.TravelMotion.ask(b,'换码后，之前发给同行人的邀请码和链接将立即失效。','换新码') || editor!==opened || !el('ex-dialog').open)return;
      const actions=[...el('ex-dialog').querySelectorAll('[data-action="reset-code"],[data-action^="copy-"]')];
      actions.forEach(node=>{node.disabled=true;delete node.dataset.copied;});
      b.textContent='正在换码…';
      try{const invite=await shared.invite(recordId,true);if(editor===opened)showCode(invite);}
      finally{if(editor===opened){b.textContent='换一个码';actions.forEach(node=>node.disabled=false);}}return;
    }
    if(action==='close-shared'){const r=getRecords().find(r=>r.id===b.dataset.id);dialog('关闭共享账本',`<p>关闭「${esc(r.title)}」后，所有成员将无法继续访问。</p><label>输入账本名称<input id="ex-close-title" required autocomplete="off"></label>`,'close-shared');editor.recordId=r.id;editor.title=r.title;el('ex-submit').textContent='确认关闭';return;}

    if(action==='delete-ledger'){const record=getRecords().find(r=>r.id===b.dataset.id);if(!record)throw new Error('账本已不存在');dialog('删除旅行账本',`<p>确定删除「${esc(record.title)}」吗？</p><p class="ex-muted">这会同时删除对应“我的旅行”中的行程、历史版本和全部费用记录，登录后同步到云端。此操作无法撤销。</p><label>输入账本名称以确认<input id="ex-delete-title" required autocomplete="off"></label>`,'delete-ledger');editor.recordId=record.id;editor.recordTitle=record.title;editor.expectedRecord=JSON.stringify(record);el('ex-submit').textContent='确认删除';el('ex-delete-title').focus();return;}

    if(action==='rename-ledger'){const record=getRecords().find(r=>r.id===(b.dataset.id||recordId));if(!record)throw new Error('账本已不存在');dialog('重命名旅行账本','<label>账本名称<input id="ex-rename-title" required maxlength="100" autocomplete="off"></label><p class="ex-muted">修改后保存新的账本名称。</p>','rename');editor.recordId=record.id;editor.expectedTitle=record.title;el('ex-rename-title').value=record.title;el('ex-rename-title').focus();el('ex-rename-title').select();return;}

    if(action==='purpose-expand'){purposeExpanded=!purposeExpanded;renderPurposeGrid();return;}
    if(action==='purpose-group'){if(b.dataset.group){const title=el('ex-entry-title');if(!title.value.trim()||title.value===el('ex-entry-category').value)title.value=b.dataset.group;chooseCategory(b.dataset.group);}else{purposeGroup='';purposeExpanded=false;renderPurposeGrid();}return;}
    if(action==='purpose-use'){const p=core.purposes(ledger()).find(p=>p.id===b.dataset.id);if(!p)throw new Error('这个选项已被修改，请重新打开记账窗口');el('ex-entry-title').value=p.title;chooseCategory(p.category);el('ex-entry-amount').focus();return;}
    if(action==='purpose-edit'){capturePurposes();purposeEditId=purposeEditId===b.dataset.id?'':b.dataset.id;renderPurposeRows();root.querySelector(purposeEditId?'[data-purpose-title="'+purposeEditId+'"]':'[data-action="purpose-edit"][data-id="'+b.dataset.id+'"]').focus({preventScroll:true});return;}
    if(action==='purpose-done'){capturePurposes();const id=b.dataset.id;purposeEditId='';renderPurposeRows();root.querySelector('[data-action="purpose-edit"][data-id="'+id+'"]').focus({preventScroll:true});return;}
    if(action==='purpose-add'){capturePurposes();if(purposeDraft.length>=60)throw new Error('常用用途最多保存 60 个');purposeEditId=uid();purposeDraft.push({id:purposeEditId,title:'',category:purposeGroup||'其他'});renderPurposeRows();root.querySelector('[data-purpose-title="'+purposeEditId+'"]').focus();return;}
    if(action==='purpose-remove'){capturePurposes();purposeDraft=purposeDraft.filter(p=>p.id!==b.dataset.id);purposeEditId='';renderPurposeRows();root.querySelector('[data-action="purpose-add"]').focus({preventScroll:true});el('ex-purpose-status').textContent='删除将在保存用途后生效。';return;}
    if(action==='purpose-cancel'){purposeEditId='';purposeDraft=core.purposes(ledger());renderPurposeRows();el('ex-purpose-manager').open=false;el('ex-purpose-status').textContent='';return;}
    if(action==='purpose-save'){capturePurposes();core.validatePurposes(purposeDraft);const next=clone(ledger());next.purposes=clone(purposeDraft);{const saving=persist(next,expected);if(saving)await saving;}expected=JSON.stringify(current().ledger||null);purposeEditId='';renderPurposeRows();renderPurposeGrid();root.querySelector('[data-action="purpose-save"]').focus({preventScroll:true});el('ex-purpose-status').textContent='选项已保存，下次记账可直接选择。';el('ex-error').textContent='';return;}
    if(action==='new-ledger')return createDialog();if(action==='open-ledger')return open(b.dataset.id);if(action==='all-ledgers'){routeSlug=null;requestedRecord=null;autoOpenRoute=false;syncUrl();showCatalog();return;}if(action==='link-ledger')return linkDialog();if(action==='back')return back();if(action==='close')return dismissEditor(b);if(action==='tab'){tab=b.dataset.tab;render();return;}if(action==='add')return entryDialog();if(action==='settings')return settings();if(action==='share')return await share();if(action==='transfer')return transfer();if(action==='settle'){const t=core.summary(ledger()).settlements.find(t=>t.from===b.dataset.from&&t.to===b.dataset.to&&t.cents===Number(b.dataset.cents));if(!t)throw new Error('余额已更新，请按最新方案记录');b.disabled=true;const next=clone(ledger());next.transfers.push({...t,id:uid(),type:'settlement',date:today()});await persist(next);notice('已记录还款，可在还款流水撤销');return;}
    if(action==='edit'||action==='refund'){const e=ledger().entries.find(e=>e.id===b.dataset.id);if(action==='edit'&&ledger().entries.some(r=>!r.deleted&&r.type==='refund'&&r.originalId===e.id)){notice('原支出已有退款。请先撤销关联退款，再修改原支出。');return;}return action==='edit'?entryDialog(e):entryDialog(null,e);}
    if(action==='delete'||action==='restore'){
      const id=b.dataset.id,owner=recordId,scope=receiptScope(),deleting=action==='delete';
      const sameLedger=()=>owner===recordId&&scope===receiptScope();
      const change=async()=>{
        if(!sameLedger())return;
        // A bill in the trash still owns its local receipt. Restoring it needs no file upload.
        await persist(core.markDeleted(ledger(),id,deleting));
        if(!sameLedger())return;
        notice(deleting?'已删除，可在流水底部恢复':'记录已恢复');
        if(deleting)window.TravelMotion?.showUndoToast('已删除这笔记录',async()=>{
          if(!sameLedger())return;
          try{await persist(core.markDeleted(ledger(),id,false));notice('记录已恢复');}catch(error){notice(error.message);}
        });
      };
      if(b.disabled)return;b.disabled=true;
      try{if(deleting&&window.TravelMotion)await window.TravelMotion.removeItem(b.closest('.ex-entry'),change);else await change();}
      finally{if(b.isConnected)b.disabled=false;}
      return;
    }
    if(action==='undo-transfer'){const next=core.markDeleted(ledger(),b.dataset.id,true,'transfers'),t=next.transfers.find(t=>t.id===b.dataset.id);if(t.poolMove){if(next.poolKeeperId!==t.to)throw new Error('请先撤销后续公款交接');next.poolKeeperId=t.from;}await persist(next);notice('已撤销这条转账记录，待结金额已重算');return;}
    if(action==='only-self'||action==='all-people'){root.querySelectorAll('[data-person]').forEach(n=>n.checked=action==='all-people'||n.dataset.person===ledger().selfId);el('ex-split-mode').value='equal';updateCalculation();return;}
    if(action==='add-person'){capturePeople();if(settingsDraft.people.length>=30)throw new Error('最多支持 30 位同行人');settingsDraft.people.push({id:uid(),name:''});renderPeople();return;}
    if(action==='remove-person'){capturePeople();const idValue=b.dataset.id;if(settingsDraft.people.length===1)throw new Error('至少保留一位旅行者');if(settingsDraft.poolKeeperId===idValue)throw new Error('请先更换公款保管人');if(settingsDraft.entries.some(e=>e.payerId===idValue||e.payers?.some(p=>p.member===idValue)||e.shares?.some(s=>s.personId===idValue))||settingsDraft.transfers.some(t=>t.from===idValue||t.to===idValue))throw new Error('这位同行人已有记录，为保留账目无法移除，可以修改姓名');settingsDraft.people=settingsDraft.people.filter(p=>p.id!==idValue);if(settingsDraft.selfId===idValue)settingsDraft.selfId=settingsDraft.people[0].id;renderPeople();return;}
    if(action==='copy-share'){try{await navigator.clipboard.writeText(el('ex-share-preview').value);el('ex-error').textContent='已复制结算单';}catch{el('ex-share-preview').select();el('ex-error').textContent='请复制已选中的结算单文字';}return;}
    if(action==='download-share'){const url=URL.createObjectURL(new Blob([el('ex-share-preview').value],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='旅行结算单-'+today()+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }catch(error){if(el('ex-dialog').open)el('ex-error').textContent=error.message;else notice(error.message);}});
  root.addEventListener('keydown',event=>{
    if(calendar&&event.key==='Escape'){event.preventDefault();event.stopPropagation();closeCalendar();return;}
    if(calendar&&event.target.matches('[data-action="calendar-day"]')){
      const value=event.target.dataset.date,d=new Date(value+'T00:00:00Z'),day=(d.getUTCDay()+6)%7;
      const shift={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-day,End:6-day}[event.key];
      if(shift!==undefined){event.preventDefault();d.setUTCDate(d.getUTCDate()+shift);const next=d.toISOString().slice(0,10);if(dateAllowed(next)){calendar.year=d.getUTCFullYear();calendar.month=d.getUTCMonth();renderCalendar(true,next);}return;}
      if(event.key==='PageUp'||event.key==='PageDown'){event.preventDefault();moveCalendarMonth(event.key==='PageUp'?-1:1);renderCalendar(true);return;}
    }
if(event.key==='Enter'&&event.target.matches('[data-purpose-title]')){event.preventDefault();root.querySelector('[data-action="purpose-save"]').click();}});
  root.addEventListener('input',event=>{if(event.target.id==='ex-entry-rate'&&editor&&!event.detail?.referenceRate)editor.rateEdited=true;if(event.target.id==='ex-search'){searchText=event.target.value;streamLimit=30;const pos=event.target.selectionStart;render();el('ex-search').focus();try{el('ex-search').setSelectionRange(pos,pos);}catch{}return;}if(editor?.mode==='entry'&&(['ex-entry-amount','ex-entry-actual','ex-entry-rate','ex-entry-date','ex-entry-date-end','ex-entry-allocation'].includes(event.target.id)||event.target.hasAttribute('data-share')))updateCalculation();});
  root.addEventListener('change',event=>{const idValue=event.target.id;if(calendar&&(idValue==='ex-calendar-year'||idValue==='ex-calendar-month')){calendar.year=Number(el('ex-calendar-year').value);calendar.month=Number(el('ex-calendar-month').value);renderCalendar();el(idValue).focus({preventScroll:true});return;}if(idValue==='ex-entry-payer'&&editor?.mode==='entry'&&!editor.original){const pool=!!event.target.selectedOptions[0]?.dataset.pool;if(pool)el('ex-multiple-payers').checked=false;el('ex-multiple-payers').disabled=pool;}if(idValue==='ex-entry-date'&&editor?.isNew&&!editor.currencyManual){const currency=core.currencyForDate(routes,event.target.value);if(el('ex-entry-currency').value!==currency){el('ex-entry-currency').value=currency;el('ex-entry-rate').value=currency==='CNY'?'1':'';el('ex-entry-actual').value='';el('ex-entry-currency').dispatchEvent(new Event('change',{bubbles:true}));editor.currencyManual=false;}}if(idValue==='ex-include-personal')return updateShare();if(editor?.mode==='entry' && idValue!=='ex-entry-note'){if(idValue==='ex-entry-currency'){editor.currencyManual=true;el('ex-entry-rate').value=event.target.value==='CNY'?'1':'';el('ex-entry-actual').value='';}updateCalculation();highlightPurpose();}});
  el('ex-form').addEventListener('submit',async event=>{event.preventDefault();if(el('ex-submit').disabled)return;const submitted=editor;el('ex-submit').disabled=true;try{
    if(editor.mode==='join'){const code=el('ex-join-code').value.trim();if(!/^\d{6}$/.test(code))throw new Error('请输入 6 位数字邀请码');const result=await shared.lookup(code);if(editor!==submitted)return;editor.mode='join-person';editor.code=code;el('ex-dialog-title').textContent='加入 '+result.title;el('ex-form-content').innerHTML='<label>你是哪位同行人？<select id="ex-join-person" required><option value="">请选择自己的姓名</option>'+result.people.map(p=>option(p.id,p.name,'')).join('')+'</select></label>';el('ex-submit').textContent='加入账本';return;}
    if(editor.mode==='join-person'){const r=await shared.join(editor.code,el('ex-join-person').value);if(editor!==submitted)return;el('ex-dialog').close();routeSlug=null;open(r.id);notice('已加入账本，可以一起记账了');return;}
    if(editor.mode==='close-shared'){if(el('ex-close-title').value!==editor.title)throw new Error('请输入完整账本名称');await shared.close(editor.recordId,editor.title);if(editor!==submitted)return;el('ex-dialog').close();showCatalog();return;}

    if(editor.mode==='delete-ledger'){if(el('ex-delete-title').value!==editor.recordTitle)throw new Error('请输入完整的账本名称以确认删除');bridge.deleteLedger(editor.recordId,editor.expectedRecord);el('ex-dialog').close();requestedRecord=null;autoOpenRoute=false;showCatalog();syncUrl();notice('账本已删除；登录后会同步此更改');return;}
    if(editor.mode==='rename'){if(getRecords().find(r=>r.id===editor.recordId)?.shared)await shared.renameLedger(editor.recordId,el('ex-rename-title').value,editor.expectedTitle);else bridge.renameLedger(editor.recordId,el('ex-rename-title').value,editor.expectedTitle);if(editor!==submitted)return;el('ex-dialog').close();if(recordId)render();else showCatalog();notice('账本名称已保存');return;}
    if(editor.mode==='new'){const title=el('ex-new-title').value.trim();if(!title)throw new Error('请填写旅行名称');const idValue=bridge.createLedger(title,routeSlug);el('ex-dialog').close();open(idValue);return;}
    if(editor.mode==='link'){const idValue=el('ex-link-record').value;const r=getRecords().find(r=>r.id===idValue);if(r?.shared)await shared.linkLedger(idValue,routeSlug);else bridge.linkLedger(idValue,routeSlug);el('ex-dialog').close();open(idValue);return;}
    let next=clone(ledger());
    if(editor.mode==='entry'){closeCalendar(false);if(!el('ex-entry-title').value.trim()){root.querySelector('[data-action="purpose-use"], [data-action="purpose-group"]')?.focus({preventScroll:true});el('ex-dialog').scrollTop=0;throw new Error('请先在顶部选择用途或分类');}const e={...editor.entry,...amount(),title:el('ex-entry-title').value.trim(),category:el('ex-entry-category').value,payerId:el('ex-entry-payer').value,date:el('ex-entry-date').value};if(!editor.original){if(el('ex-entry-allocation').value==='range'){e.dateEnd=el('ex-entry-date-end').value;if(!e.date||!e.dateEnd)throw new Error('请选择完整的起止日期');}else delete e.dateEnd;const ids=[...root.querySelectorAll('[data-person]:checked')].map(n=>n.dataset.person);e.shares=readSplit(e.baseCents);e.participants=ids;e.payer=e.payerId;e.splitMode=el('ex-split-mode').value;e.splitValues=Object.fromEntries(ids.map(id=>[id,e.splitMode==='equal'?0:core.decimal(root.querySelector('[data-share="'+id+'"]').value,['shares','percent'].includes(e.splitMode)?6:2)]));e.payers=el('ex-multiple-payers').checked?[...root.querySelectorAll('[data-payer-amount]')].map(n=>({member:n.dataset.payerAmount,amount:core.decimal(n.value||'0')})).filter(p=>p.amount>0):[{member:e.payerId,amount:e.baseCents}];e.note=el('ex-entry-note').value.trim();e.fromPool=!!el('ex-entry-payer').selectedOptions[0]?.dataset.pool;if(e.fromPool){e.payerId=editor.entry.fromPool?editor.entry.payerId:ledger().poolKeeperId;e.payer=e.payerId;e.payers=[{member:e.payerId,amount:e.baseCents}];}}next=core.upsert(next,e);}
    if(editor.mode==='settings'){capturePeople();next=settingsDraft;}
    if(editor.mode==='pool-keeper')next=core.changePoolKeeper(next,el('ex-pool-keeper').value,uid(),today());
    if(editor.mode==='pool-topup')next.transfers.push({id:uid(),type:'pool_topup',from:el('ex-topup-from').value,to:next.poolKeeperId,cents:core.decimal(el('ex-topup-amount').value),date:el('ex-topup-date').value});
    if(editor.mode==='budgets'){next.categoryBudgets=Object.fromEntries([...root.querySelectorAll('[data-category-budget]')].filter(n=>n.value.trim()).map(n=>[n.dataset.categoryBudget,core.decimal(n.value)]));next.budgetCents=el('ex-budget').value.trim()?core.decimal(el('ex-budget').value):null;for(const input of root.querySelectorAll('[data-member-budget]')){const value=input.value.trim()?core.decimal(input.value):null,person=next.people.find(p=>p.id===input.dataset.memberBudget);if(value!==core.memberBudget(next,person.id))person.budgetCents=value;}}
    if(editor.mode==='transfer')next.transfers.push({id:uid(),type:'settlement',from:el('ex-transfer-from').value,to:el('ex-transfer-to').value,cents:core.decimal(el('ex-transfer-amount').value),date:el('ex-transfer-date').value});
    if(editor.mode==='budgets'&&!['team','board'].includes(tab))tab='tools';
    if(editor.mode==='entry')tab='overview';
    const saving=persist(next,expected);if(saving)await saving;if(editor!==submitted)return;window.TravelMotion?.completed(el('ex-submit'));el('ex-dialog').close();notice('已保存账本；预算和结算已更新');
  }catch(error){if(editor===submitted)el('ex-error').textContent=error.message;}finally{if(!editor||editor===submitted)el('ex-submit').disabled=false;}});
  window.addEventListener('travel-expense-open',event=>open(event.detail));
  el('ex-dialog').addEventListener('close',()=>{if(el('ex-dialog').open)return;if(receiptImageUrl){URL.revokeObjectURL(receiptImageUrl);receiptImageUrl=null;}if(editor?.mode==='new'&&!recordId){if(standalone)showCatalog();else back();}editor=null;});
  window.addEventListener('travel-expense-new',()=>createDialog());
  window.addEventListener('travel-account-switched',event=>{stream=null;receiptAccount=event.detail?.id||event.detail?.user?.id||'local';receiptScopeLoaded='';receiptIds=new Set();el('ex-dialog').close();root.hidden=true;document.getElementById('travel-directions').hidden=standalone;recordId=null;editor=null;autoOpenRoute=true;});
  window.addEventListener('travel-ledger-conflict',event=>{const conflict=event.detail.find(c=>c.original===recordId);if(conflict){recordId=conflict.copy;syncUrl();notice('检测到两处同时修改，已打开保留完整记录的本机冲突副本。请核对后继续。');}});
  window.addEventListener('travel-account-ready',()=>{if(standalone)showCatalog();});
  window.addEventListener('travel-records-change',()=>{if(writingLocal)return;const replacement=getRecords().find(r=>r.shared?.sourceId===recordId);if(replacement){recordId=replacement.id;syncUrl();}if(recordId&&!root.hidden)render();else if(standalone&&!el('ex-dialog').open)showCatalog();});
  window.travelCatalogReady?.then(catalog=>{if(!catalog)return;routes.splice(0,routes.length,...catalog.routes);const requested=new URLSearchParams(location.search).get('trip');if(routeBySlug(requested))routeSlug=requested;window.dispatchEvent(new Event('travel-records-change'));});
  if(standalone){bridge.showLibrary();showCatalog();}else if(location.hash==='#expenses')bridge.showLibrary();
})();
