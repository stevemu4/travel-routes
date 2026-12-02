/* Shared browser/server ledger rules. All CNY amounts are integer cents. */
(function (scope) {
  'use strict';
  const CURRENCIES = {CNY:2,USD:2,EUR:2,GBP:2,ISK:0,JPY:0,KRW:0,HKD:2,TWD:2,THB:2,SGD:2,AUD:2,NZD:2,CAD:2,CHF:2,NOK:2,SEK:2,DKK:2,VND:0,MYR:2,IDR:2};
  const NEW_CATEGORIES = ['交通/加油','住宿','餐饮','超市','门票活动','通讯','签证保险','购物','其他'];
  const CATEGORIES = [...NEW_CATEGORIES,'交通','活动门票'];
  const DEFAULT_PURPOSES = [['酒店','住宿'],['民宿','住宿'],['机票','交通'],['租车','交通'],['打车','交通'],['加油','交通'],['早餐','餐饮'],['午餐','餐饮'],['晚餐','餐饮'],['咖啡','餐饮'],['门票','活动门票'],['体验活动','活动门票'],['伴手礼','购物'],['日用品','购物'],['上网卡','其他']].map(([title,category],i)=>({id:'purpose-default-'+i,title,category}));
  const MAX = 10000000000;
  const copy = value => JSON.parse(JSON.stringify(value));
  const fail = message => { throw new Error(message); };
  const integer = (n,max=MAX) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const text = (s,max=100) => typeof s === 'string' && s.length <= max;
  const id = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(s);
  function decimal(value, digits=2) {
    const s=String(value).trim();
    if(!new RegExp('^\\d+(?:\\.\\d{1,'+Math.max(1,digits)+'})?$').test(s) || (digits===0 && s.includes('.'))) fail('金额格式不正确，最多 '+digits+' 位小数');
    const [whole,fraction='']=s.split('.');const result=Number(BigInt(whole)*10n**BigInt(digits)+BigInt(fraction.padEnd(digits,'0')||'0'));
    if(!integer(result))fail('金额或汇率超出可记录范围');return result;
  }
  function converted(amountMinor,currency,rateMicros) {
    if(!Object.hasOwn(CURRENCIES,currency)||!integer(amountMinor)||!integer(rateMicros)||!rateMicros)fail('币种、金额或汇率不正确');
    const denom=10n**BigInt(CURRENCIES[currency])*1000000n;
    const result=Number((BigInt(amountMinor)*BigInt(rateMicros)*100n+denom/2n)/denom);
    if(!integer(result))fail('折算金额超出范围');return result;
  }
  function equalShares(cents, people) {
    if(!people.length)fail('至少选择一位分摊人');
    return people.map((personId,i)=>({personId,cents:Math.floor(cents/people.length)+(i<cents%people.length?1:0)}));
  }
  // Read-time defaults never mutate or resave a legacy ledger.
  const participants = entry => entry.participants || (entry.shares || []).map(s=>s.personId);
  const payers = entry => entry.type==='expense' && entry.payers || [{member:entry.payerId,amount:entry.baseCents}];
  function normalizeEntry(entry) {
    const e=copy(entry);e.payer=e.payerId;
    if(e.type==='expense'){e.participants=[...participants(e)];e.payers=copy(payers(e));e.splitMode ||= 'legacy';}
    e.note ||= '';return e;
  }
  function split(cents, selected, mode='equal', values={}, order=selected) {
    if(!integer(cents)||!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length)fail('至少选择一位参与人');
    const ids=order.filter(id=>selected.includes(id));if(ids.length!==selected.length)fail('参与人不在成员列表中');
    if(mode==='equal')return equalShares(cents,ids);
    const parts=ids.map(personId=>({personId,cents:values[personId]??0}));
    if(!parts.every(p=>integer(p.cents)))fail('分摊份数、金额或比例格式不正确');
    if(mode==='amount'||mode==='custom'){if(parts.reduce((n,p)=>n+p.cents,0)!==cents)fail('分摊金额之和必须等于该笔人民币金额');return parts;}
    if(!['shares','percent'].includes(mode))fail('分摊方式不正确');
    const total=parts.reduce((n,p)=>n+p.cents,0);
    if(!total || (mode==='percent'&&total!==100000000))fail(mode==='percent'?'比例之和必须为 100%':'份数合计必须大于零');
    return proportional(cents,parts);
  }
  function refundShares(ledger,entry){
    const original=ledger.entries.find(e=>e.id===entry.originalId);let before=0;
    for(const e of ledger.entries){if(e.id===entry.id)break;if(!e.deleted&&e.type==='refund'&&e.originalId===entry.originalId)before+=e.baseCents;}
    const previous=proportional(before,original.shares),after=proportional(before+entry.baseCents,original.shares);
    return after.map((s,i)=>({personId:s.personId,cents:s.cents-previous[i].cents}));
  }
  function relation(entry,selfId,ledger) {
    const original=entry.type==='refund'?ledger.entries.find(e=>e.id===entry.originalId):entry;
    const shares=entry.type==='refund'?refundShares(ledger,entry):entry.shares;
    const owed=shares?.find(s=>s.personId===selfId)?.cents||0;
    const paid=payers(entry).filter(p=>p.member===selfId).reduce((n,p)=>n+p.amount,0);
    return {owed,paid,involved:participants(original).includes(selfId)||paid>0,lent:paid-owed};
  }
  function journeyDays(route) {
    return (route?.days||[]).map((day,index)=>{const m=day.d?.match(/^(\d{1,2})\/(\d{1,2})/);return {date:day.date||(m?`${route.year}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`:''),title:day.t||'',index};}).filter(d=>d.date);
  }
  function dayGroup(date,route) {
    const days=journeyDays(route),hit=days.find(d=>d.date===date);
    if(!date)return {key:'undated',title:'未填写日期',order:'9999'};
    if(hit)return {key:date,title:`${Number(date.slice(5,7))}/${Number(date.slice(8))} 第${hit.index+1}天 · ${hit.title}`,order:date};
    if(days.length&&date<days[0].date)return {key:'before',title:'行前准备',order:'0000'};
    if(days.length&&date>days.at(-1).date)return {key:'after',title:'行程结束后',order:'9998'};
    return {key:date,title:date,order:date};
  }
  function groupEntries(entries,route) {
    const groups=new Map();
    for(const entry of entries){for(const date of entryDates(entry).length?entryDates(entry):['']){
      const group=dayGroup(date,route);if(!groups.has(group.key))groups.set(group.key,{...group,rows:[],total:0});
      const target=groups.get(group.key),daily=date?allocation(entry,date):entry;
      target.rows.push({entry,date});if(entry.status==='paid')target.total+=(entry.type==='refund'?-1:1)*daily.baseCents;
    }}
    return [...groups.values()].sort((a,b)=>a.order.localeCompare(b.order));
  }
  function proportional(cents, shares) {
    const total=shares.reduce((n,s)=>n+s.cents,0);if(!total)fail('原支出没有可退款金额');
    const parts=shares.map((s,i)=>{const product=BigInt(cents)*BigInt(s.cents);return {...s,i,cents:Number(product/BigInt(total)),remainder:product%BigInt(total)};});
    let left=cents-parts.reduce((n,s)=>n+s.cents,0);
    for(const part of [...parts].sort((a,b)=>a.remainder===b.remainder?a.i-b.i:a.remainder>b.remainder?-1:1)){if(left--<=0)break;part.cents++;}
    return parts.map(({personId,cents})=>({personId,cents}));
  }
  // UTC day numbers keep calendar allocations independent of timezone and DST.
  function dateNumber(date) {
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))fail('消费日期不正确');
    const ms=Date.parse(date+'T00:00:00Z');
    if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==date)fail('消费日期不正确');
    return ms/86400000;
  }
  function dateSpan(entry){
    const start=dateNumber(entry.date),end=dateNumber(entry.dateEnd),count=end-start+1;
    if(count<1||count>366)fail('结束日期不能早于开始日期，最多均摊 366 天');
    return {start,count};
  }
  function entryDates(entry) {
    if(entry.dateEnd===undefined)return entry.date?[entry.date]:[];
    const {start,count}=dateSpan(entry);
    return Array.from({length:count},(_,i)=>new Date((start+i)*86400000).toISOString().slice(0,10));
  }
  function allocation(entry,date) {
    let count=1,index=0;
    if(entry.dateEnd===undefined){if(!entry.date||date!==entry.date)return null;}
    else{
      const span=dateSpan(entry);
      if(typeof date!=='string'||date<entry.date||date>entry.dateEnd)return null;
      try{index=dateNumber(date)-span.start;}catch{return null;}
      count=span.count;
    }
    if(entry.type!=='expense')return {date,baseCents:entry.baseCents,shares:[]};
    // Rotate remainder cents, preserving person totals while balancing daily totals.
    let offset=0;
    const shares=entry.shares.map(share=>{const remainder=share.cents%count,extra=(index-offset+count)%count<remainder;offset=(offset+remainder)%count;return {personId:share.personId,cents:Math.floor(share.cents/count)+(extra?1:0)};});
    return {date,baseCents:shares.reduce((n,s)=>n+s.cents,0),shares};
  }
  function blank(personId='self') { return {schema:1,selfId:personId,people:[{id:personId,name:'我'}],budgetCents:null,personalBudgetCents:null,entries:[],transfers:[]}; }
  function memberBudget(ledger,personId){
    const person=ledger.people.find(p=>p.id===personId);
    if(!person)return null;
    if(person.budgetCents!==undefined)return person.budgetCents;
    return personId===ledger.selfId?ledger.personalBudgetCents??null:null;
  }
  function purposes(ledger){return copy(ledger.purposes===undefined?DEFAULT_PURPOSES:ledger.purposes);}
  function validatePurposes(items){
    if(!Array.isArray(items)||items.length>60)fail('常用用途最多保存 60 个');
    const ids=new Set(),names=new Set();
    for(const p of items){if(!p||!id(p.id)||ids.has(p.id)||!text(p.title,40)||!p.title.trim()||p.title!==p.title.trim()||!CATEGORIES.includes(p.category))fail('请填写用途名称（1–40 字）并选择分类');const key=p.title.normalize('NFKC').toLowerCase();if(names.has(key))fail('用途名称重复，请使用不同名称');ids.add(p.id);names.add(key);}
    return true;
  }
  function validate(ledger) {
    if(!ledger||ledger.schema!==1||!Array.isArray(ledger.people)||!ledger.people.length||ledger.people.length>30)fail('同行人资料不正确');
    if(ledger.purposes!==undefined)validatePurposes(ledger.purposes);
    const people=new Set();for(const p of ledger.people){if(!p||!id(p.id)||people.has(p.id)||!text(p.name,40)||!p.name.trim())fail('同行人姓名或编号不正确');if(p.budgetCents!==undefined&&p.budgetCents!==null&&!integer(p.budgetCents))fail('成员预算不正确');people.add(p.id);}
    if(ledger.poolKeeperId!==undefined&&ledger.poolKeeperId!==null&&!people.has(ledger.poolKeeperId))fail('公款保管人不在成员中');
    if(ledger.categoryBudgets!==undefined&&(!ledger.categoryBudgets||Array.isArray(ledger.categoryBudgets)||typeof ledger.categoryBudgets!=='object'||Object.entries(ledger.categoryBudgets).some(([k,v])=>!CATEGORIES.includes(k)||!integer(v))))fail('分类预算不正确');
    if(!people.has(ledger.selfId))fail('请指定哪位是自己');
    for(const key of ['budgetCents','personalBudgetCents'])if(ledger[key]!==null&&!integer(ledger[key]))fail('预算不正确');
    if(!Array.isArray(ledger.entries)||ledger.entries.length>1000||!Array.isArray(ledger.transfers)||ledger.transfers.length>1000)fail('账本记录数量超出范围');
    const ids=new Set();const originals=new Map();
    for(const e of ledger.entries){
      if(!e||!id(e.id)||ids.has(e.id))fail('账目编号重复或不正确');ids.add(e.id);
      if(!['expense','refund'].includes(e.type)||!['paid','planned'].includes(e.status)||!text(e.title)||!e.title.trim()||!CATEGORIES.includes(e.category)||!people.has(e.payerId))fail('账目内容不正确');
      if(!Object.hasOwn(CURRENCIES,e.currency)||!integer(e.amountMinor)||e.amountMinor===0||!integer(e.rateMicros)||!e.rateMicros||!integer(e.baseCents)||!e.baseCents||!['rate','actual'].includes(e.baseMode))fail('账目金额不正确');
      if(e.currency==='CNY'&&(e.rateMicros!==1000000||e.baseCents!==e.amountMinor))fail('人民币金额必须保持一致');
      if(e.baseMode==='rate'&&converted(e.amountMinor,e.currency,e.rateMicros)!==e.baseCents)fail('折算金额与汇率不一致');
      if(!text(e.date,10)||e.date&&(!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||!Number.isFinite(Date.parse(e.date+'T00:00:00Z'))||new Date(e.date+'T00:00:00Z').toISOString().slice(0,10)!==e.date))fail('消费日期不正确');
      if(e.dateEnd!==undefined){if(e.type!=='expense')fail('退款按单日记录，不参与多日均摊');dateSpan(e);}
      if(e.createdAt!==undefined&&(typeof e.createdAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(e.createdAt)||!Number.isFinite(Date.parse(e.createdAt))||new Date(e.createdAt).toISOString()!==e.createdAt))fail('录入时间不正确');
      if(e.day!==null&&(!integer(e.day,30)||e.day===0))fail('旅行天数不正确');
      if(e.deleted!==undefined&&typeof e.deleted!=='boolean')fail('删除状态不正确');
      if(e.fromPool!==undefined&&typeof e.fromPool!=='boolean')fail('公款标记不正确');
      if(e.fromPool&&(e.type!=='expense'||payers(e).length!==1))fail('公款必须由一位实际保管人付款');
      if(e.note!==undefined&&!text(e.note,2000))fail('备注最多 2000 字');
      if(e.payer!==undefined&&e.payer!==e.payerId)fail('付款人编号不一致');
      if(e.type==='expense'){
        if(e.participants!==undefined&&(!Array.isArray(e.participants)||!e.participants.length||new Set(e.participants).size!==e.participants.length||!e.participants.every(p=>people.has(p))||e.participants.length!==e.shares?.length||!e.participants.every(p=>e.shares.some(s=>s.personId===p))))fail('参与人与分摊名单不一致');
        if(e.payers!==undefined&&(!Array.isArray(e.payers)||!e.payers.length||e.payers.length>people.size||new Set(e.payers.map(p=>p?.member)).size!==e.payers.length||!e.payers.every(p=>p&&people.has(p.member)&&integer(p.amount)&&p.amount>0)||e.payers.reduce((n,p)=>n+p.amount,0)!==e.baseCents||!e.payers.some(p=>p.member===e.payerId)))fail('多人付款金额之和必须等于该笔人民币金额，且包含主付款人');
        if(e.splitMode!==undefined&&!['legacy','equal','amount','custom','shares','percent'].includes(e.splitMode))fail('分摊方式不正确');
        if(e.splitValues!==undefined&&(!e.splitValues||typeof e.splitValues!=='object'||Array.isArray(e.splitValues)||Object.keys(e.splitValues).some(p=>!people.has(p)||!integer(e.splitValues[p]))))fail('分摊参数不正确');
        if(!Array.isArray(e.shares)||!e.shares.length||e.shares.length>people.size||new Set(e.shares.map(s=>s?.personId)).size!==e.shares.length||!e.shares.every(s=>s&&people.has(s.personId)&&integer(s.cents))||e.shares.reduce((n,s)=>n+s.cents,0)!==e.baseCents)fail('分摊金额之和必须等于该笔人民币金额');
        originals.set(e.id,e);
      }else if(e.status!=='paid'||!id(e.originalId))fail('退款必须关联一笔实际支出');
    }
    const refunded=new Map();for(const e of ledger.entries.filter(e=>!e.deleted&&e.type==='refund')){
      const original=originals.get(e.originalId);if(!original||original.deleted||original.status!=='paid'||e.payerId!==original.payerId||e.category!==original.category)fail('退款对应的原支出不正确');
      const sum=(refunded.get(original.id)||0)+e.baseCents;if(sum>original.baseCents)fail('退款合计不能超过原支出');refunded.set(original.id,sum);
    }
    for(const t of ledger.transfers){if(t?.type!==undefined&&!['settlement','pool_topup'].includes(t.type))fail('转账类型不正确');if(!t||!id(t.id)||ids.has(t.id)||!people.has(t.from)||!people.has(t.to)||t.from===t.to&&t.type!=='pool_topup'||!integer(t.cents)||t.cents===0||!text(t.date,10)||(t.deleted!==undefined&&typeof t.deleted!=='boolean'))fail('结算记录不正确');if(t.date)dateNumber(t.date);if(t.poolMove!==undefined&&(typeof t.poolMove!=='boolean'||t.type!=='settlement'))fail('公款交接标记不正确');ids.add(t.id);}
    if(ledger.entries.reduce((n,e)=>n+e.baseCents,0)>MAX*100||ledger.transfers.reduce((n,t)=>n+t.cents,0)>MAX*100)fail('账本总金额超出范围');
    return true;
  }
  function valid(value){try{return validate(value);}catch{return false;}}
  function summary(ledger) {
    validate(ledger);return summaryOfValidatedLedger(ledger);
  }
  function summaryOfValidatedLedger(ledger) {
    const people=Object.fromEntries(ledger.people.map(p=>[p.id,{...p,paid:0,owed:0,planned:0,balance:0}]));
    const categories=Object.fromEntries(CATEGORIES.map(c=>[c,0]));let paid=0,planned=0;
    const active=ledger.entries.filter(e=>!e.deleted);const originals=new Map(active.filter(e=>e.type==='expense').map(e=>[e.id,e]));const refunds=new Map();
    for(const e of active){
      if(e.type==='refund'){refunds.set(e.originalId,(refunds.get(e.originalId)||0)+e.baseCents);continue;}
      if(e.status==='planned'){planned+=e.baseCents;for(const s of e.shares)people[s.personId].planned+=s.cents;continue;}
      paid+=e.baseCents;categories[e.category]+=e.baseCents;for(const p of payers(e))people[p.member].paid+=p.amount;for(const s of e.shares)people[s.personId].owed+=s.cents;
    }
    for(const [originalId,cents] of refunds){const e=originals.get(originalId);paid-=cents;categories[e.category]-=cents;people[e.payerId].paid-=cents;for(const s of proportional(cents,e.shares))people[s.personId].owed-=s.cents;}
    for(const person of Object.values(people))person.balance=person.paid-person.owed;
    for(const t of ledger.transfers.filter(t=>!t.deleted)){people[t.from].balance+=t.cents;people[t.to].balance-=t.cents;}
    const debtors=Object.values(people).filter(p=>p.balance<0).map(p=>({id:p.id,left:-p.balance}));const creditors=Object.values(people).filter(p=>p.balance>0).map(p=>({id:p.id,left:p.balance}));const settlements=[];
    const memberOrder=new Map(ledger.people.map((p,i)=>[p.id,i]));
    while(debtors.length&&creditors.length){
      const sort=(a,b)=>b.left-a.left||memberOrder.get(a.id)-memberOrder.get(b.id);
      debtors.sort(sort);creditors.sort(sort);const d=debtors[0],c=creditors[0],cents=Math.min(d.left,c.left);
      settlements.push({from:d.id,to:c.id,cents});d.left-=cents;c.left-=cents;if(!d.left)debtors.shift();if(!c.left)creditors.shift();
    }
    return {paid,planned,forecast:paid+planned,people,categories,settlements,refunds:Object.fromEntries(refunds)};
  }
  function upsert(ledger,entry) {
    const next=copy(ledger);const index=next.entries.findIndex(e=>e.id===entry.id),saved=copy(entry);
    if(index>=0){
      if(next.entries.some(e=>!e.deleted&&e.type==='refund'&&e.originalId===entry.id))fail('这笔支出已有退款，请先撤销关联退款再修改原支出');
      // Creation time belongs to the original entry, including when a plan becomes paid.
      // Legacy entries have no reliable original timestamp; never invent one on edit.
      if(next.entries[index].createdAt===undefined)delete saved.createdAt;else saved.createdAt=next.entries[index].createdAt;
      next.entries[index]=saved;
    }else{saved.createdAt=new Date().toISOString();next.entries.push(saved);}
    validate(next);return next;
  }
  function markDeleted(ledger,idValue,deleted=true,kind='entries') {const next=copy(ledger);const entry=next[kind]?.find(e=>e.id===idValue);if(!entry)fail('记录已不存在');entry.deleted=deleted;validate(next);return next;}
  function shareText(ledger,title,includePersonal=false) {
    const shared=copy(ledger);
    if(!includePersonal){shared.entries=shared.entries.filter(e=>e.type==='expense'&&(e.shares.length>1||payers(e).some(p=>p.member!==e.shares[0].personId))||e.type==='refund');const ids=new Set(shared.entries.filter(e=>e.type==='expense').map(e=>e.id));shared.entries=shared.entries.filter(e=>e.type!=='refund'||ids.has(e.originalId));}
    const result=summary(shared), money=c=>'¥'+(c/100).toFixed(2), person=id=>ledger.people.find(p=>p.id===id).name;
    const lines=[title+' · 费用结算单',includePersonal?'包含个人消费明细':'仅共同费用与代付，不含各自个人消费','实际净支出 '+money(result.paid)+' ｜ 待发生 '+money(result.planned),'','费用明细'];
    for(const e of shared.entries.filter(e=>!e.deleted)){const origin=e.type==='refund'?ledger.entries.find(o=>o.id===e.originalId):e;lines.push(['消费日期：'+(e.date||'未填写'),e.dateEnd?'至 '+e.dateEnd+'（'+entryDates(e).length+' 天均摊）':'',e.status==='planned'?'计划':e.type==='refund'?'退款':'支出',e.title,money(e.baseCents),e.currency!=='CNY'?e.amountMinor/10**CURRENCIES[e.currency]+' '+e.currency:'',person(e.payerId)+(e.type==='refund'?'收回':'付款')].filter(Boolean).join(' · '));if(e.type==='expense'){lines.push('  全笔分摊：'+e.shares.map(s=>person(s.personId)+' '+money(s.cents)).join('，'));if(e.dateEnd)for(const date of entryDates(e)){const daily=allocation(e,date);lines.push('  '+date+' '+money(daily.baseCents)+'：'+daily.shares.map(s=>person(s.personId)+' '+money(s.cents)).join('，'));}}else lines.push('  关联：'+origin.title+'（按原分摊退回）');}
    lines.push('','每人承担与垫付');for(const p of Object.values(result.people))lines.push(p.name+'：承担 '+money(p.owed)+'，净付款 '+money(p.paid));
    lines.push('','尚需结算');lines.push(...(result.settlements.length?result.settlements.map(t=>person(t.from)+' → '+person(t.to)+' '+money(t.cents)):['当前已结清']));
    lines.push('','已记录转账');lines.push(...shared.transfers.filter(t=>!t.deleted).map(t=>(t.date||'')+' '+person(t.from)+' → '+person(t.to)+' '+money(t.cents)));
    return lines.join('\n');
  }
  function poolSummary(ledger) {
    const topups=ledger.transfers.filter(t=>!t.deleted&&t.type==='pool_topup').reduce((n,t)=>n+t.cents,0);
    const spent=ledger.entries.filter(e=>!e.deleted&&e.status==='paid'&&e.type==='expense'&&e.fromPool).reduce((n,e)=>n+e.baseCents,0);
    const refunds=ledger.entries.filter(e=>!e.deleted&&e.type==='refund'&&ledger.entries.find(o=>o.id===e.originalId)?.fromPool).reduce((n,e)=>n+e.baseCents,0);
    return {topups,spent:spent-refunds,balance:topups-spent+refunds};
  }
  function changePoolKeeper(ledger,keeper,transferId,date) {
    const next=copy(ledger),old=ledger.poolKeeperId,balance=poolSummary(ledger).balance;
    if(old&&old!==keeper&&balance<0)fail('公款已透支，请补齐后再交接');
    if(old&&old!==keeper&&balance>0)next.transfers.push({id:transferId,type:'settlement',poolMove:true,from:old,to:keeper,cents:balance,date});
    next.poolKeeperId=keeper;validate(next);return next;
  }
  function currencyForDate(routes,date) {
    const route=routes.find(r=>journeyDays(r).some(d=>d.date===date));
    return route?.currency && Object.hasOwn(CURRENCIES,route.currency)?route.currency:({'Atlantic/Reykjavik':'ISK','Europe/Brussels':'EUR'}[route?.timezone]||'CNY');
  }
  const fixed=(minor,digits=2)=>{const sign=minor<0?'-':'';const n=BigInt(Math.abs(minor)),scale=10n**BigInt(digits);return sign+String(n/scale)+(digits?'.'+String(n%scale).padStart(digits,'0'):'');};
  function csvCell(value) {let text=String(value??'');if(/^[\s]*[=+@-]/.test(text)&&!/^-[0-9]+(?:\.[0-9]+)?$/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}
  const csvRows=rows=>'\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
  function exportCsv(ledger,route) {
    validate(ledger);const person=id=>ledger.people.find(p=>p.id===id)?.name||id;
    const rows=[['日期','行程日','标题','分类','原币','原币金额','汇率','折算金额（CNY）','付款人','参与人',...ledger.people.map(p=>p.name+'分摊（CNY）'),'备注','类型']];
    for(const e of ledger.entries.filter(e=>!e.deleted)){
      const original=e.type==='refund'?ledger.entries.find(o=>o.id===e.originalId):e;
      const shares=e.type==='refund'?refundShares(ledger,e):e.shares,sign=e.type==='refund'?-1:1;
      rows.push([e.date+(e.dateEnd?' 至 '+e.dateEnd:''),dayGroup(e.date,route).title,e.title,e.category,e.currency,e.amountMinor===undefined?'':fixed(sign*e.amountMinor,CURRENCIES[e.currency]),e.rateMicros===undefined?'':fixed(e.rateMicros,6),fixed(sign*e.baseCents),payers(e).map(p=>person(p.member)+' '+fixed(p.amount)).join('；'),participants(original).map(person).join('；'),...ledger.people.map(p=>fixed(sign*(shares.find(s=>s.personId===p.id)?.cents||0))),e.note||'',e.status==='planned'?'planned':e.type+(e.fromPool?' (fromPool)':'')]);
    }
    for(const t of ledger.transfers.filter(t=>!t.deleted))rows.push([t.date,dayGroup(t.date,route).title,person(t.from)+' → '+person(t.to),'','CNY',fixed(t.cents),'1.000000',fixed(t.cents),person(t.from),person(t.to),...ledger.people.map(()=>''),'不计入消费',t.poolMove?'pool_handover':t.type||'settlement']);
    const s=summary(ledger);return {detail:csvRows(rows),summary:csvRows([['成员','已付（CNY）','应摊（CNY）','净额（CNY）'],...Object.values(s.people).map(p=>[p.name,fixed(p.paid),fixed(p.owed),fixed(p.balance)]),['全程消费',fixed(s.paid),'',''],['公款余额',fixed(poolSummary(ledger).balance),'','']])};
  }
  const api={memberBudget,refundShares,poolSummary,changePoolKeeper,currencyForDate,exportCsv,fixed,CURRENCIES,CATEGORIES,NEW_CATEGORIES,participants,payers,normalizeEntry,split,relation,journeyDays,dayGroup,groupEntries,MAX,decimal,converted,equalShares,proportional,entryDates,allocation,blank,purposes,validatePurposes,validate,valid,summary,summaryOfValidatedLedger,upsert,markDeleted,shareText};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else scope.TravelExpenses=api;
})(typeof globalThis!=='undefined'?globalThis:this);
