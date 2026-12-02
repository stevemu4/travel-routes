/* The generated journey uses the same day / stop / map interaction as saved routes.
   Coordinates come from independent place lookup, never from model output. */
(() => {
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const colors=['#d88835','#527bd5','#a16ed5','#db6f94','#399c99','#6c8f49','#be6847'];
 const state={id:null,day:-1,stop:null,mobile:'list',scroll:0,center:null,zoom:null,count:0};
 const weatherCache=new Map();
 const icon=(path)=>`<svg viewBox="0 0 24 24" class="ui-icon" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
 const arrow=icon('M5 12h14m-6-6 6 6-6 6');
 const pin=icon('M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6');
 function dateAt(start,index){if(!start)return null;const d=new Date(start+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+index);return {iso:d.toISOString().slice(0,10),month:d.getUTCMonth()+1,day:d.getUTCDate(),week:'日一二三四五六'[d.getUTCDay()]};}
 const total=s=>s.days.flatMap(d=>d.stops).length;
 const located=s=>s.days.flatMap(d=>d.stops).filter(p=>p.place).length;
 function tabs(s){return `<nav class="journey-days" aria-label="选择旅行日期"><button data-view-day="-1" aria-pressed="${state.day===-1}"><small>完整</small><strong>路线</strong></button>${s.days.map((d,i)=>{const date=dateAt(s.start,i);return `<button data-view-day="${i}" style="--day-color:${colors[i%colors.length]}" aria-pressed="${state.day===i}" aria-label="第 ${i+1} 天，${esc(d.city)}${date?'，'+date.iso:''}"><small>${date?'周'+date.week:'第 '+(i+1)+' 天'}</small><strong>${date?date.day:String(i+1).padStart(2,'0')}</strong></button>`;}).join('')}</nav>`;}
 function stopHTML(stop,di,si,own){const placed=!!stop.place,label=stop.place?.label;return `<li data-stop="${esc(stop.id)}"><button class="stop-heading" ${placed?`data-focus-stop="${esc(stop.id)}"`:'disabled'} aria-label="${esc(stop.name)}${placed?'，在地图中定位':'，位置待确认'}"><span class="stop-order">${String(si+1).padStart(2,'0')}</span><span><strong>${esc(label&&label!==stop.name?label:stop.name)}</strong>${label&&label!==stop.name?`<small>${esc(stop.name)}</small>`:''}</span>${placed?pin:''}</button><p>${esc(stop.note)}</p><div class="stop-tools">${placed?`<span class="verified-location">${stop.place.matchMethod==='automatic'?'已匹配地图':'位置已确认'}</span>${own?`<button data-locate="${esc(stop.id)}" data-day="${di}">更正位置</button>`:''}`:`<span class="pending-location">${stop.locationStatus==='ambiguous'?'有同名地点 · 待选择':stop.locationStatus==='unmatched'?'未找到位置':'位置待匹配'}</span>${own?`<button data-locate="${esc(stop.id)}" data-day="${di}">选择位置</button>`:''}`}<a class="text-link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stop.query)}" target="_blank" rel="noreferrer">${placed?'打开导航':'地图搜索'} ${arrow}</a></div><div class="candidate-list"></div></li>`;}
 function cardHTML(day,di,s){const date=dateAt(s.start,di),count=day.stops.filter(x=>x.place).length;return `<article class="day-card experience-day" data-day-card="${di}" style="--day-color:${colors[di%colors.length]}"><header class="day-title"><button class="day-bubble" data-view-day="${di}" aria-label="只看第 ${di+1} 天">${String(di+1).padStart(2,'0')}</button><div><h2>${esc(day.theme)}</h2><p>${date?`${date.month}/${date.day} 周${date.week}`:'第 '+(di+1)+' 天'} · ${esc(day.city)} · ${day.stops.length} 个地点</p></div></header><div class="stay-area"><span>住宿区域</span>${esc(day.stayArea)}</div><ol class="stop-list">${day.stops.map((x,si)=>stopHTML(x,di,si,s.owned)).join('')}</ol><div class="day-footer">${s.owned?`<button data-edit-day="${di}" aria-expanded="false">编辑当天安排</button><button data-revise-day="${di}" aria-expanded="false">AI 调整</button>`:`<span>${count} / ${day.stops.length} 个地点已上地图</span>`}</div><div class="day-editor"></div></article>`;}
 function matchingHTML(s,matching){const n=located(s),remaining=total(s)-n;return `<div class="location-progress"><div><strong>${matching?'正在匹配地图地点':remaining?'还有 '+remaining+' 个地点待确认':'沿途地点已就绪'}</strong><span>${n} / ${total(s)} 个地点已放入地图${matching?' · 可先浏览每日安排':''}</span></div>${s.owned&&remaining?`<button ${matching?'data-stop-matching':'data-match-all'}>${matching?'暂停':'自动匹配'}</button>`:''}</div>`;}
 function markup(s,{badge,dateLabel,steps,matching=false}){
  if(state.id!==s.id){Object.assign(state,{id:s.id,day:-1,stop:null,mobile:'list',scroll:0,center:null,zoom:null,count:0});}
  const own=s.owned,ready=s.stage==='ready';
  return `${ready?steps(2):''}<header class="experience-header"><div><div class="trip-meta">${badge(s)}<span>${esc(dateLabel(s))}</span></div><h1>${esc(s.title)}</h1><div class="journey-facts"><span>${s.days.length} 天</span><span>${total(s)} 个地点</span><span>${esc(({driving:'自驾旅行',walking:'步行探索',transit:'公共交通'})[s.travelMode]||'旅行路线')}</span></div></div><div class="trip-actions">${own?(ready?'<button class="primary" data-save>保存为私人行程</button>':s.visibility==='public'?('<button data-private>改为私人</button>'+(s.hasUnpublishedChanges?'<button class="primary" data-publish>更新公开版本</button>':'')):'<button class="primary" data-publish>发布行程</button>'):'<a class="link-button" href="/">公开行程</a>'}${s.visibility==='public'?'<button data-copy-link>复制公开链接</button>':''}${window.TRAVEL_GUEST?'':'<a class="link-button" href="/journeys/">我的行程</a>'}</div></header>${s.summary?`<details class="journey-description"><summary>关于这趟旅行</summary><p>${esc(s.summary)}</p></details>`:''}${ready?'<p class="ready-note">每日安排已生成，地图地点会逐步匹配。确认满意后保存，默认仅自己可见。</p>':''}${s.hasUnpublishedChanges?'<p class="owner-note publication-notice" role="status">修改已私人保存。点击“更新公开版本”后，其他用户才会看到新版本。</p>':''}<div class="experience-mobile-switch" aria-label="行程视图"><button data-mobile-view="list" aria-pressed="${state.mobile==='list'}">每日安排</button><button data-mobile-view="map" aria-pressed="${state.mobile==='map'}">路线地图</button></div><div class="experience-layout" data-mobile="${state.mobile}"><section class="experience-sidebar" aria-label="每日安排">${tabs(s)}<div class="experience-scroll"><div class="day-section-heading"><h2>每日安排</h2><button data-view-day="-1">看全部 ${s.days.length} 天</button></div><div class="journey-weather" role="region" aria-label="出行天气"></div><div class="experience-cards">${s.days.map((d,i)=>cardHTML(d,i,s)).join('')}</div></div></section><aside class="experience-map-panel" aria-label="行程地图">${matchingHTML(s,matching)}<div class="experience-map-wrap"><div id="journey-map" aria-label="沿途地点与每日路线"></div><div class="journey-map-caption"><span>YOUR JOURNEY / ON THE MAP</span><strong data-map-title>整趟旅行，一眼看见。</strong><p data-map-count></p><small>连线表示游览顺序，不代表实际道路。</small></div><button class="map-fit" data-fit-map>查看完整路线</button></div><div class="map-day-legend">${s.days.map((d,i)=>`<button data-view-day="${i}" style="--day-color:${colors[i%colors.length]}" aria-label="查看第 ${i+1} 天"><i></i>${i+1}</button>`).join('')}</div><p class="map-source">地点：Wikidata · 底图：OpenStreetMap${own?' · 有歧义的地点可在每日安排中选择位置':' · 待确认的地点尚未显示，需由创建者补全'}</p></aside></div>`;
 }
 function mount(root,s,{fetchWeather}){
  let disposed=false,map=null,layers=null,markers=new Map(),weatherTicket=0;const $=q=>root.querySelector(q);const side=$('.experience-scroll');
  const host=$('#journey-map');
  const narrow=matchMedia('(max-width: 800px)');
  let tilesStarted=false,hasViewport=false;
  function showTiles(){
    if(!map || tilesStarted || (narrow.matches && state.mobile!=='map'))return;
    window.attachTravelBasemap(L,map,host);
    tilesStarted=true;
  }
  if(window.L){map=L.map(host,{scrollWheelZoom:false,zoomControl:true});showTiles();layers=L.layerGroup().addTo(map);}
  else host.innerHTML='<div class="experience-map-empty">地图暂不可用，仍可浏览每日安排或打开导航。</div>';
  function visibleDays(){return s.days.map((day,i)=>({day,i})).filter(x=>state.day<0||x.i===state.day);}
  function fit(){if(!map || (narrow.matches && state.mobile!=='map'))return;hasViewport=true;const points=visibleDays().flatMap(({day})=>day.stops.filter(x=>x.place).map(x=>[x.place.lat,x.place.lon]));if(points.length)map.fitBounds(L.latLngBounds(points),{padding:[48,48],maxZoom:14,animate:!!window.TravelMotion && !window.TravelMotion.prefersReducedMotion()});else map.setView([25,10],2);}
  function addSegment(left,right,color) {
   if(!map || !left?.place || !right?.place)return;
   L.polyline([[left.place.lat,left.place.lon],[right.place.lat,right.place.lon]],{color,weight:3,opacity:.8,dashArray:'7 6'}).addTo(layers);
  }
  function addMarker(day,i,j) {
   const p=day.stops[j],color=colors[i%colors.length];
   if(!map || !p?.place || markers.has(p.id))return;
   const ll=[p.place.lat,p.place.lon];
   const marker=L.circleMarker(ll,{radius:p.id===state.stop?10:7,weight:3,color:'#fff',fillColor:color,fillOpacity:1}).addTo(layers);const popup=document.createElement('div');const title=document.createElement('strong');title.textContent=p.place.label||p.name;const sub=document.createElement('p');sub.textContent=`第 ${i+1} 天 · 第 ${j+1} 站 · ${day.city}`;popup.append(title,sub);marker.bindPopup(popup).on('click',()=>focusStop(p.id,false));markers.set(p.id,marker);
  }
  function draw(fitView=true) {
   layers?.clearLayers();markers.clear();
   for(const {day,i} of visibleDays())day.stops.forEach((stop,j)=>{
     addMarker(day,i,j);addSegment(stop,day.stops[j+1],colors[i%colors.length]);
   });
   updateCaption();
   if(fitView)fit();
  }
  function updateCaption() {
   const count=visibleDays().reduce((n,{day})=>n+day.stops.filter(stop=>stop.place).length,0);
   $('[data-map-title]').textContent=state.day<0?'整趟旅行，一眼看见。':`第 ${state.day+1} 天 · ${s.days[state.day].city}`;
   $('[data-map-count]').textContent=count?`${count} 个地图地点 · 点击标记查看对应安排`:s.owned?'匹配地点后，路线会显示在这里。':'这段行程的地点尚待创建者确认。';
   $('.journey-map-caption').classList.toggle('is-empty',!count);
  }
  function focusStop(id,pan=true){
   const marker=markers.get(id);
   if(!marker)return;
   state.stop=id;
   let selected;
   root.querySelectorAll('[data-stop]').forEach(row=>{
    const active=row.dataset.stop===id;
    row.classList.toggle('is-selected',active);
    if(active)selected=row;
   });
   if(pan){
    if(narrow.matches)setMobile('map',false);
    if(hasViewport)map.panTo(marker.getLatLng(),{animate:!window.TravelMotion?.prefersReducedMotion()});
    else map.setView(marker.getLatLng(),14,{animate:false});
    hasViewport=true;
    marker.openPopup();
   }else{
    if(narrow.matches)setMobile('list');
    window.TravelMotion?.safeScrollIntoView(selected,{block:'nearest'});
   }
   markers.forEach((point,key)=>point.setRadius(key===id?10:7));
  }
  async function weather(){if(window.TRAVEL_GUEST)return;const ticket=++weatherTicket,di=Math.max(0,state.day),day=s.days[di],p=day.stops.filter(x=>x.place).at(-1),box=$('.journey-weather'),date=dateAt(s.start,di);if(!p){box.innerHTML=`<div class="weather-top"><strong>出行参考</strong><span>${esc(day.city)}</span></div><p>地点匹配后，显示当地天气。</p>`;return;}
   box.innerHTML=`<div class="weather-top"><strong>出行参考</strong><span>${esc(day.city)}</span></div><p>正在查看当地天气…</p>`;
   try{const key=[s.id,p.place.lat,p.place.lon,date?.iso].join(':'),cached=weatherCache.get(key);const value=cached&&Date.now()-cached.at<600000?cached.data:await fetchWeather(di);weatherCache.set(key,{at:Date.now(),data:value});if(disposed||ticket!==weatherTicket)return;
    if(value.unavailable){box.innerHTML=`<div class="weather-top"><strong>出行参考</strong><span>${esc(day.city)}</span></div><p>天气暂时无法更新。</p><button data-retry-weather>重试天气</button>`;weatherCache.delete(key);return;}
    const forecast=date&&value.daily.find(x=>x.date===date.iso),c=value.current,code=forecast?.weather_code??c.weather_code;const desc=code===0?'晴':code<=3?'多云':code<=48?'雾':code<=67?'有雨':code<=77?'有雪':code<=82?'阵雨':code<=86?'阵雪':'雷雨';
    const temp=forecast?`${forecast.temperature_2m_min??'—'}–${forecast.temperature_2m_max??'—'}°`:`${c.temperature_2m??'—'}°C`;
    box.innerHTML=`<div class="weather-top"><strong>${forecast?'出行日天气':'当地当前天气'}</strong><span>${esc(value.location?.city||day.city)} · 第 ${di+1} 天</span></div><div class="weather-value"><strong>${esc(temp)}</strong><span>${desc}</span></div><p>${forecast?`${date.iso} · 降雨概率 ${forecast.precipitation_probability_max??'—'}%`:esc(c.time.replace('T',' '))+'（当地） · 风速 '+(c.wind_speed_10m??'—')+' m/s'}</p>${!forecast?`<small>${date?'出行日期不在预报范围内，临近出发再查看。':'尚未设置出发日期，当前天气仅供参考。'}</small>`:''}<small>${value.location?.name?'参考地点：'+esc(value.location.name)+' · ':''}${value.stale?'暂用缓存天气 · ':''}Open-Meteo · 更新于 ${esc(value.fetchedAt.slice(11,16))} UTC</small>`;
   }catch{if(!disposed&&ticket===weatherTicket)box.innerHTML='<strong>出行参考</strong><p>天气暂时无法更新。</p><button data-retry-weather>重试天气</button>';}
  }
  function selectDay(di,fitView=true){const oldDay=state.day;state.day=di;state.stop=null;root.querySelectorAll('[data-stop]').forEach(el=>el.classList.remove('is-selected'));root.querySelectorAll('[data-view-day]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.viewDay)===di)));root.querySelectorAll('[data-day-card]').forEach(el=>el.hidden=di>=0&&Number(el.dataset.dayCard)!==di);window.TravelMotion?.switchDay(root.querySelector('.journey-days [data-view-day="'+oldDay+'"]'),root.querySelector('.journey-days [data-view-day="'+di+'"]'),root.querySelector('[data-day-card="'+di+'"]'));if(fitView){side.scrollTop=0;hasViewport=false;}const all=$('.day-section-heading [data-view-day]');all.hidden=di<0;draw(fitView);weather();}
  function setMobile(view,fitIfNeeded=true){
   if(view===state.mobile)return;
   state.mobile=view;
   $('.experience-layout').dataset.mobile=view;
   root.querySelectorAll('[data-mobile-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mobileView===view)));
   if(view==='map'){
    map?.invalidateSize({pan:false});showTiles();
    if(fitIfNeeded && !hasViewport)fit();
   }
   window.TravelMotion?.enter(view==='map'?$('.experience-map-panel'):$('.experience-sidebar'),4);
  }
  const click=e=>{
   const b=e.target.closest('button');
   if(!b)return;
   if(b.dataset.viewDay!==undefined){
    const di=Number(b.dataset.viewDay);
    if(b.classList.contains('day-bubble') && di===state.day)selectDay(-1);
    else if(di!==state.day)selectDay(di);
   }
   if(b.dataset.focusStop)focusStop(b.dataset.focusStop);
   if(b.dataset.mobileView)setMobile(b.dataset.mobileView);
   if(b.hasAttribute('data-fit-map')){if(state.day===-1)fit();else selectDay(-1);}
   if(b.hasAttribute('data-retry-weather'))weather();
  };
  const dayKeys=e=>{
   if(!e.target.matches('.journey-days [data-view-day]'))return;
   const buttons=[...root.querySelectorAll('.journey-days [data-view-day]')],i=buttons.indexOf(e.target);
   const target={Home:0,End:buttons.length-1,ArrowLeft:Math.max(0,i-1),ArrowRight:Math.min(buttons.length-1,i+1)}[e.key];
   if(target===undefined)return;
   e.preventDefault();buttons[target].click();buttons[target].focus({preventScroll:true});
   const clip=$('.journey-days'),tab=buttons[target].getBoundingClientRect(),bounds=clip.getBoundingClientRect();
   if(tab.left<bounds.left)clip.scrollLeft-=bounds.left-tab.left;
   else if(tab.right>bounds.right)clip.scrollLeft+=tab.right-bounds.right;
  };
  root.addEventListener('keydown',dayKeys);
  root.addEventListener('click',click);
  const refit=!state.center||state.count!==located(s);
  selectDay(state.day,refit);side.scrollTop=state.scroll;
  if(map&&state.center&&!refit){map.setView(state.center,state.zoom,{animate:false});hasViewport=true;}
  const resize=()=>{map?.invalidateSize({pan:false});showTiles();if(!hasViewport)fit();};
  window.addEventListener('resize',resize);
  function updateMatching(next, matching, fields) {
    if(disposed || next.id!==s.id)return;
    s=next;
    const meter=$('.location-progress');
    if(meter){
      const temp=document.createElement('template');temp.innerHTML=matchingHTML(s,matching);
      if(window.TravelMotion)window.TravelMotion.patchMarkup(meter,temp.content.firstElementChild.innerHTML);
      else meter.outerHTML=matchingHTML(s,matching);
    }
    if(!fields)return;
    const day=s.days[fields.day],index=day.stops.findIndex(p=>p.id===fields.stopId);
    if(index<0)return;
    const stop=day.stops[index],row=root.querySelector('[data-stop="'+stop.id+'"]');
    if(row){
      const html=stopHTML(stop,fields.day,index,s.owned);
      if(window.TravelMotion){
        const temp=document.createElement('template');temp.innerHTML=html;
        window.TravelMotion.patchMarkup(row,temp.content.firstElementChild.innerHTML);
      }else row.outerHTML=html;
    }
    if(s.hasUnpublishedChanges && !root.querySelector('.publication-notice')){
      const notice=document.createElement('p');notice.className='owner-note publication-notice';notice.setAttribute('role','status');
      notice.textContent='修改已私人保存。点击“更新公开版本”后，其他用户才会看到新版本。';$('.experience-header').after(notice);
      const publish=document.createElement('button');publish.className='primary';publish.dataset.publish='';publish.textContent='更新公开版本';$('.trip-actions [data-private]')?.after(publish);
    }
    if(state.day<0 || state.day===fields.day) {
      addMarker(day,fields.day,index);
      const color=colors[fields.day%colors.length];
      addSegment(day.stops[index-1],stop,color);
      addSegment(stop,day.stops[index+1],color);
      updateCaption();
      if(fields.day===Math.max(0,state.day))weather();
    }
  }
  return {updateMatching,destroy(){disposed=true;state.scroll=side.scrollTop;state.count=located(s);if(map){state.center=hasViewport?map.getCenter():null;state.zoom=hasViewport?map.getZoom():null;map.remove();}root.removeEventListener('click',click);root.removeEventListener('keydown',dayKeys);window.removeEventListener('resize',resize);},showDay:di=>selectDay(di)};
 }
 window.TravelJourneyExperience={markup,mount};
})();
