/* One accessible calendar for the creation forms. The form keeps an ISO date value. */
(() => {
 const icon=path=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
 const calendarIcon=icon('M8 3v4m8-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Z');
 const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
 function parse(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const [y,m,d]=value.split('-').map(Number),date=new Date(y,m-1,d,12);return iso(date)===value?date:null;}
 let field=null,trigger=null,month=null,cursor=null,serial=0;
 const dialog=document.createElement('dialog');dialog.className='travel-calendar';dialog.id='travel-calendar';dialog.setAttribute('aria-labelledby','calendar-title');document.body.append(dialog);
 const allowed=d=>{const v=iso(d);return (!field.min||v>=field.min)&&(!field.max||v<=field.max);};
 function clamp(date){
  const value=iso(date);
  if(field.min && value<field.min)return parse(field.min)||date;
  if(field.max && value>field.max)return parse(field.max)||date;
  return date;
 }
 const monthIndex=d=>d.getFullYear()*12+d.getMonth();
 function position(){
  if(!trigger||innerWidth<=640)return;
  const box=trigger.closest('.date-control').getBoundingClientRect();
  const width=Math.min(340,innerWidth-32),height=dialog.offsetHeight||430;
  const left=Math.max(16,Math.min(box.left,innerWidth-width-16));
  const top=box.bottom+8+height<=innerHeight-16?box.bottom+8:Math.max(16,box.top-8-height);
  Object.assign(dialog.style,{width:width+'px',left:left+'px',top:top+'px'});
 }
 function build(){
  dialog.innerHTML=`<div class="calendar-heading"><h2 id="calendar-title"></h2><button type="button" data-calendar-close aria-label="关闭日历">${icon('m6 6 12 12M6 18 18 6')}</button></div>
    <div class="calendar-toolbar"><button type="button" data-month="-1" aria-label="上个月">${icon('m15 6-6 6 6 6')}</button>
      <div class="calendar-month"><label><span class="calendar-sr">年份</span><select data-calendar-year aria-label="年份"></select></label><label><span class="calendar-sr">月份</span><select data-calendar-month aria-label="月份"></select></label></div>
      <button type="button" data-month="1" aria-label="下个月">${icon('m9 6 6 6-6 6')}</button></div>
    <div class="calendar-week" aria-hidden="true">${['一','二','三','四','五','六','日'].map(d=>`<span>${d}</span>`).join('')}</div>
    <div class="calendar-days" role="group"></div><div class="calendar-footer"><button type="button" data-calendar-clear>日期待定</button><button type="button" data-calendar-today>今天</button></div>
    <p class="calendar-hint">方向键选择日期 · Enter 确认</p>`;
  dialog.querySelector('h2').textContent=field.dataset.dateLabel||'选择日期';
  const low=parse(field.min),high=parse(field.max);
  const firstYear=low?.getFullYear()??Math.min(2020,month.getFullYear());
  const lastYear=high?.getFullYear()??Math.max(2119,month.getFullYear());
  const yearSelect=dialog.querySelector('[data-calendar-year]');
  for(let y=firstYear;y<=lastYear;y++)yearSelect.add(new Option(y+' 年',String(y)));
  const monthSelect=dialog.querySelector('[data-calendar-month]');
  for(let m=0;m<12;m++)monthSelect.add(new Option((m+1)+' 月',String(m)));
  dialog.querySelector('[data-calendar-clear]').hidden=field.required||!field.value;
  dialog.querySelector('[data-calendar-today]').hidden=!allowed(new Date());
 }
 function renderMonth(direction=0){
  const year=month.getFullYear(),m=month.getMonth(),today=iso(new Date()),selected=field.value;
  const first=new Date(year,m,1,12),start=new Date(year,m,1-(first.getDay()+6)%7,12);
  const grid=dialog.querySelector('.calendar-days'),yearSelect=dialog.querySelector('[data-calendar-year]'),monthSelect=dialog.querySelector('[data-calendar-month]');
  yearSelect.value=String(year);monthSelect.value=String(m);
  const low=parse(field.min),high=parse(field.max);
  const minimum=low?monthIndex(low):Number(yearSelect.options[0].value)*12;
  const maximum=high?monthIndex(high):Number(yearSelect.options[yearSelect.options.length-1].value)*12+11;
  for(const option of monthSelect.options){const index=year*12+Number(option.value);option.disabled=index<minimum||index>maximum;}
  dialog.querySelector('[data-month="-1"]').disabled=monthIndex(month)<=minimum;
  dialog.querySelector('[data-month="1"]').disabled=monthIndex(month)>=maximum;
  grid.setAttribute('aria-label',year+' 年 '+(m+1)+' 月日期');
  grid.innerHTML=Array.from({length:42},(_,i)=>{
   const d=new Date(start);d.setDate(start.getDate()+i);const v=iso(d);
   return `<button type="button" data-date="${v}" class="${d.getMonth()!==m?'adjacent ':''}${v===today?'today ':''}${v===selected?'selected':''}" aria-label="${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日" aria-pressed="${v===selected}" ${v===today?'aria-current="date"':''} tabindex="${v===iso(cursor)?0:-1}" ${allowed(d)?'':'disabled'}>${d.getDate()}</button>`;
  }).join('');
  if(direction)window.TravelMotion?.animate(grid,[{opacity:.6,transform:'translateX('+Math.sign(direction)*6+'px)'},{opacity:1,transform:'none'}],170);
 }
 function moveTo(date,focus=true){
  const previous=monthIndex(month);
  const yearSelect=dialog.querySelector('[data-calendar-year]');
  const earliest=new Date(Number(yearSelect.options[0].value),0,1,12);
  const latest=new Date(Number(yearSelect.options[yearSelect.options.length-1].value),11,31,12);
  cursor=clamp(date<earliest?earliest:date>latest?latest:date);
  month=new Date(cursor.getFullYear(),cursor.getMonth(),1,12);
  const direction=monthIndex(month)-previous;
  if(direction)renderMonth(direction);
  else{dialog.querySelector('[data-date][tabindex="0"]')?.setAttribute('tabindex','-1');}
  const day=dialog.querySelector(`[data-date="${iso(cursor)}"]`);
  if(day){day.tabIndex=0;if(focus)day.focus({preventScroll:true});}
 }
 function open(input,button){
  if(input.disabled)return;
  field=input;trigger=button;cursor=clamp(parse(input.value)||new Date());cursor.setHours(12,0,0,0);
  month=new Date(cursor.getFullYear(),cursor.getMonth(),1,12);
  build();renderMonth();button.setAttribute('aria-expanded','true');dialog.showModal();position();
  dialog.querySelector('[data-date][tabindex="0"]')?.focus({preventScroll:true});
 }
 function commit(value){
  if(!field?.isConnected)return;
  if(field.value!==value){field.value=value;field.setCustomValidity('');field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));}
  dialog.close();
 }
 dialog.addEventListener('close',()=>{if(dialog.open)return;trigger?.setAttribute('aria-expanded','false');if(trigger?.isConnected)trigger.focus({preventScroll:true});field=null;trigger=null;});
 dialog.addEventListener('click',e=>{
  if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();return;}
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.date)commit(b.dataset.date);
  else if(b.dataset.month){moveTo(new Date(month.getFullYear(),month.getMonth()+Number(b.dataset.month),1,12),false);if(b.disabled)dialog.querySelector('[data-date][tabindex="0"]')?.focus({preventScroll:true});}
  else if(b.hasAttribute('data-calendar-clear'))commit('');
  else if(b.hasAttribute('data-calendar-today'))commit(iso(new Date()));
  else if(b.hasAttribute('data-calendar-close'))dialog.close();
 });
 dialog.addEventListener('change',e=>{
  if(e.target.matches('[data-calendar-year],[data-calendar-month]'))moveTo(new Date(Number(dialog.querySelector('[data-calendar-year]').value),Number(dialog.querySelector('[data-calendar-month]').value),1,12),false);
 });
 dialog.addEventListener('keydown',e=>{
  if(!e.target.matches('[data-date]'))return;
  const day=parse(e.target.dataset.date),delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
  if(Object.hasOwn(delta,e.key))day.setDate(day.getDate()+delta[e.key]);
  else if(e.key==='Home'||e.key==='End'){const index=(day.getDay()+6)%7;day.setDate(day.getDate()+(e.key==='Home'?-index:6-index));}
  else if(e.key==='PageUp'||e.key==='PageDown'){day.setDate(1);day.setMonth(day.getMonth()+(e.key==='PageUp'?-1:1));}
  else return;
  e.preventDefault();moveTo(day);
 });
 function enhance(root=document){
  const selector='input[type="date"]:not([data-calendar-ready])';
  const inputs=root.matches?.(selector)?[root]:root.querySelectorAll(selector);
  inputs.forEach(input=>{
   input.dataset.calendarReady='true';if(!input.id)input.id='travel-date-'+(++serial);
   const label=input.labels?.[0];input.dataset.dateLabel=(label?.textContent||'选择日期').replace(/选填.*/, '').trim();
   input.type='text';input.placeholder='年-月-日';input.pattern='[0-9]{4}-[0-9]{2}-[0-9]{2}';input.maxLength=10;input.autocomplete='off';input.inputMode='numeric';input.classList.add('date-value');
   const wrap=document.createElement('div');wrap.className='date-control';input.before(wrap);wrap.append(input);
   const button=document.createElement('button');button.type='button';button.className='date-trigger';button.innerHTML=calendarIcon;button.setAttribute('aria-label','选择'+input.dataset.dateLabel);button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','travel-calendar');button.setAttribute('aria-expanded','false');button.disabled=input.disabled;wrap.append(button);
   button.addEventListener('click',()=>open(input,button));input.addEventListener('keydown',e=>{if(e.key==='ArrowDown'&&e.altKey){e.preventDefault();open(input,button);}});
   function validate(){
    const value=input.value;
    input.setCustomValidity(!value?'':!parse(value)?'请输入有效日期，例如 2027-02-10':(input.min&&value<input.min)||(input.max&&value>input.max)?'请选择范围内的有效日期':'');
   }
   input.addEventListener('input',event=>{
    if(!event.isComposing && !event.inputType?.startsWith('delete') && /^(?:\d{5,8}|\d{4}-\d{3,4})$/.test(input.value)){
     const digits=input.value.replace(/-/g,''),before=input.value.slice(0,input.selectionStart).replace(/-/g,'').length;
     input.value=[digits.slice(0,4),digits.slice(4,6),digits.slice(6)].filter(Boolean).join('-');
     const caret=before+(before>4?1:0)+(before>6?1:0);input.setSelectionRange(caret,caret);
    }
    validate();
   });
   input.addEventListener('change',validate);validate();
  });
 }
 window.TravelDatePicker={enhance};enhance();
 const observer = new MutationObserver(records => {
   for (const record of records) for (const node of record.addedNodes) {
     if (node.nodeType === 1 && node.isConnected) enhance(node);
   }
   if (dialog.open && !field?.isConnected) dialog.close();
 });
 const scopes=document.querySelectorAll('#studio,#catalog-editor,form');
 const observe=()=>scopes.forEach(node=>observer.observe(node,{childList:true,subtree:true}));
 observe();
 addEventListener('pagehide',()=>observer.disconnect());
 addEventListener('pageshow',()=>{observe();enhance();});
 addEventListener('resize',()=>{if(dialog.open)position();});
})();
