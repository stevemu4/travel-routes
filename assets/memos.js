(() => {
 const core=window.TravelMemos,store=window.travelMemosStore;if(!core||!store)return;
 const $=s=>document.querySelector(s),form=$('#memo-form'),dialog=$('#memo-dialog');
 let selectedDate='',editing=null;
 const deletions=[],drafts=new Map();
 const field=n=>form.elements.namedItem(n),notice=text=>$('#memo-notice').textContent=text;
 const draftKey=id=>'travel-memo-draft:'+JSON.stringify([store.identity?.id||null,id]);
 function draftFor(key){
  try{return drafts.get(key)||JSON.parse(sessionStorage.getItem(key));}catch{return drafts.get(key);}
 }
 function rememberDraft(){
  if(!editing)return;
  const text=field('content').value;
  const draft={text,original:editing.original,stamp:editing.stamp};
  if(text===editing.original){forgetDraft(editing.key);return;}
  drafts.set(editing.key,draft);
  try{sessionStorage.setItem(editing.key,JSON.stringify(draft));}catch{}
 }
 function forgetDraft(key){drafts.delete(key);try{sessionStorage.removeItem(key);}catch{}}
 field('content').addEventListener('input',rememberDraft);
 // Keep earlier preview fields visible as ordinary text.
 function content(x){
  const parts=[x.body.startsWith(x.title)?x.body:[x.title,x.body].filter(Boolean).join('\n')];
  if(x.amount)parts.push('金额：'+x.currency+' '+x.amount);
  if(x.due)parts.push('查阅日期：'+x.due);
  if(x.done)parts.push(x.kind==='deposit'?'已退回':'已完成');
  return parts.join('\n');
 }
 function open(item=null){
  const key=draftKey(item?.id||''),draft=draftFor(key),original=item?content(item):'';
  editing={key,original:draft?.original??original,stamp:draft?.stamp??item?.updatedAt};
  form.reset();$('#memo-form-error').textContent='';field('id').value=item?.id||'';field('content').value=draft?.text??original;
  $('#memo-dialog-title').textContent=item?'修改备忘':draft?'继续写备忘':'写一条备忘';
  dialog.showModal();field('content').focus();
 }
 let lastView=null;
 function render(){
  $('#memo-status').textContent=store.status;$('#memo-status').dataset.syncState=store.syncState;$('#memo-sync').hidden=store.syncState!=='error';
  $('#memo-import').hidden=!store.guestCount;$('#memo-import').disabled=!!store.identity?.offline;
  $('#memo-login').hidden=!!store.identity&&!store.identity.offline;
  $('#memo-login').textContent=store.identity?.offline?'重新登录':'登录同步';$('#memo-add').disabled=store.blocked;
  const all=core.live(store.value).sort((a,b)=>core.recordedDate(b).localeCompare(core.recordedDate(a))||(b.createdAt||b.updatedAt)-(a.createdAt||a.updatedAt));
  const snapshot=JSON.stringify([store.identity?.id,selectedDate,all]);
  if(lastView===snapshot)return;
  lastView=snapshot;
  const dates=[...new Set(all.map(core.recordedDate))];if(selectedDate&&!dates.includes(selectedDate))dates.push(selectedDate);dates.sort().reverse();
  const filter=$('#memo-date-filter');filter.replaceChildren();
  filter.hidden=dates.length<2&&!selectedDate;filter.labels[0].hidden=filter.hidden;
  filter.closest('.memo-filter').hidden=!dates.length;
  for(const date of ['',...dates]){const option=document.createElement('option');option.value=date;option.textContent=date?date.replaceAll('-','/'):'全部日期';filter.append(option);}filter.value=selectedDate;
  const items=all.filter(x=>!selectedDate||core.recordedDate(x)===selectedDate),list=$('#memo-list');const retained=new Map(Array.from(list.querySelectorAll('[data-memo-id]'),el=>[el.dataset.memoId,el]));
  const update=()=>{list.querySelector('.memo-empty')?.remove();$('#memo-count').textContent=items.length+' 条';
  if(!items.length){const empty=document.createElement('p');empty.className='memo-empty';empty.textContent=selectedDate?'这一天没有备忘。可以切换到全部日期查看。':'还没有备忘。点“写一条”，记下你想记住的事。';list.append(empty);}
  let cursor=list.firstChild;
  for(const x of items){
   const existing=retained.get(x.id);
   if(existing){retained.delete(x.id);const body=existing.querySelector('.memo-content'),date=existing.querySelector('time'),label=core.recordedDate(x);if(body.textContent!==content(x))body.textContent=content(x);date.dateTime=label;date.textContent=label.replaceAll('-','/');if(existing!==cursor)list.insertBefore(existing,cursor);cursor=existing.nextSibling;continue;}
   const card=document.createElement('article');card.className='memo-card';
   const body=document.createElement('p');body.className='memo-content';body.textContent=content(x);
   const footer=document.createElement('footer'),time=document.createElement('time');time.dateTime=core.recordedDate(x);time.textContent=core.recordedDate(x).replaceAll('-','/');const header=document.createElement('header');header.className='memo-card-heading';header.append(time);
   for(const [action,label] of [['edit','修改'],['delete','删除']]){const button=document.createElement('button');button.dataset[action]=x.id;button.textContent=label;footer.append(button);}
   card.dataset.memoId=x.id;card.append(header,body,footer);list.insertBefore(card,cursor);
  }
  for(const stale of retained.values())stale.remove();
  };
  if(window.TravelMotion)window.TravelMotion.flipList(retained.values(),update);else update();
 }
 $('#memo-date-filter').onchange=e=>{selectedDate=e.target.value;if(window.TravelMotion)window.TravelMotion.swapPanel($('#memo-list'),render);else render();};
 $('#memo-add').onclick=()=>open();$('#memo-close').onclick=()=>{rememberDraft();dialog.close();};
 form.onsubmit=e=>{
  e.preventDefault();try{
   const previous=core.live(store.value).find(x=>x.id===field('id').value),text=field('content').value.trim();
   if(!text)throw new Error('先写一点内容吧');
   const result=store.upsert({id:field('id').value,title:text.split('\n')[0].slice(0,120),body:text,trip:'',kind:'note',amount:'',currency:'CNY',due:'',done:false},editing?.stamp);
   if(editing)forgetDraft(editing.key);editing=null;
   if(!previous||result.copied){selectedDate='';render();}window.TravelMotion?.completed(form.querySelector('[type=submit]'));dialog.close();notice(result.copied?'原备忘已有变动，你写的内容已另存为新备忘':'已保存');
  }catch(error){$('#memo-form-error').textContent=error.message;}
 };
 $('#memo-list').onclick=e=>{
  const button=e.target.closest('button');if(!button)return;
  try{const id=button.dataset.edit||button.dataset.delete,item=core.live(store.value).find(x=>x.id===id);if(!item)return;
   if(button.dataset.edit)open(item);
   if(button.dataset.delete){
     const owner=store.identity?.id;
     const commit=()=>{if(owner!==store.identity?.id)return;try{store.remove(id);const entry={id,owner};deletions.push(entry);$('#memo-undo').hidden=false;notice('已删除');window.TravelMotion?.showUndoToast('已删除备忘',()=>restore(entry));}catch(error){notice(error.message);}};
     if(window.TravelMotion)window.TravelMotion.removeItem(button.closest('article'),commit);else commit();
   }
  }catch(error){notice(error.message);}
 };
 function restore(entry){
  if(!entry||entry.owner!==store.identity?.id||!deletions.includes(entry))return;
  try{store.restore(entry.id);deletions.splice(deletions.indexOf(entry),1);$('#memo-undo').hidden=!deletions.length;notice('已恢复');}catch(e){notice(e.message);}
 }
 $('#memo-undo').onclick=()=>restore(deletions.at(-1));
 $('#memo-sync').onclick=()=>store.connect();$('#memo-import').onclick=()=>{try{store.importGuest();notice('已导入到当前账号');}catch(e){notice(e.message);}};
 window.addEventListener('travel-memos-change',render);
 window.addEventListener('travel-memos-account-change',()=>{editing=null;if(dialog.open)dialog.close();form.reset();deletions.length=0;selectedDate='';render();$('#memo-undo').hidden=true;notice('已切换账号');});
 render();
})();
