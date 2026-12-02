(() => { const start = () => {
(() => {
  const panel=document.querySelector('#trip-weather');
  if(!panel||!window.TRIP)return;
  const trip=window.TRIP, select=panel.querySelector('select'), content=panel.querySelector('#weather-content');
  const status=panel.querySelector('#weather-status'), refresh=panel.querySelector('#weather-refresh');
  const cache=new Map();let controller,version=0,lastAttempt=0,lastFailed=false;
  const weatherKey=key=>'travel-weather:'+trip.slug+':'+key;
  function previousWeather(key){
    try {
      const data=cache.get(key) || JSON.parse(localStorage.getItem(weatherKey(key))||'null');
      const age=Date.now()-Date.parse(data?.fetchedAt);
      if(data?.current?.time && data.daily?.length && age>=0 && age<24*60*60*1000){cache.set(key,data);return data;}
      cache.delete(key);
    }catch{}
  }
  const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const numeric=(value,suffix='')=>typeof value==='number'&&Number.isFinite(value)?`${Math.round(value*10)/10}${suffix}`:'—';
  const codes={0:'晴',1:'大部晴朗',2:'局部多云',3:'阴',45:'雾',48:'雾凇',51:'小毛毛雨',53:'毛毛雨',55:'强毛毛雨',56:'冻毛毛雨',57:'强冻毛毛雨',61:'小雨',63:'中雨',65:'大雨',66:'冻雨',67:'强冻雨',71:'小雪',73:'中雪',75:'大雪',77:'雪粒',80:'阵雨',81:'较强阵雨',82:'强阵雨',85:'阵雪',86:'强阵雪',95:'雷暴',96:'雷暴伴冰雹',99:'强雷暴伴冰雹'};
  const condition=code=>codes[code]||'暂无天气描述';
  const shortDate=date=>date.slice(5).replace('-','/');
  const clock=time=>time?time.slice(11,16):'—';
  const occurrences=trip.days.flatMap((day,dayIndex)=>day.s.map((stop,stopIndex)=>{
    const match=day.d.match(/(\d{1,2})\/(\d{1,2})/);
    return {dayIndex,stopIndex,stop,date:match?`${trip.year}-${match[1].padStart(2,'0')}-${match[2].padStart(2,'0')}`:null};
  }));
  if(!occurrences.length){panel.hidden=true;return;}
  for(const item of occurrences){
    const option=document.createElement('option');option.value=`${item.dayIndex}:${item.stopIndex}`;
    option.textContent=`${trip.days[item.dayIndex].d.split(' ')[0]} · ${item.stop.n}`;select.append(option);
  }
  const selected=()=>occurrences.find(item=>`${item.dayIndex}:${item.stopIndex}`===select.value)||occurrences[0];
  const metric=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  function render(data,item) {
    const expanded=content.querySelector('.weather-forecast')?.open||false;
    const brief=document.querySelector('#weather-brief');
    const day=data.daily.find(day=>day.date===item.date);
    const first=data.daily[0]?.date,last=data.daily.at(-1)?.date;
    const stale=data.stale||Date.now()-Date.parse(data.fetchedAt)>30*60*1000;
    if(brief)brief.innerHTML=`<span class="condition-eyebrow">${escape(item.stop.n.replace(/^🛏\s*/, '').split(' / ')[0])}</span><span class="weather-reading"><strong>${numeric(data.current.temperature_2m,'°C')}</strong><span>${condition(data.current.weather_code)}</span></span><span class="weather-observed">${stale?'上次天气':'当前天气'} · ${shortDate(data.current.time.slice(0,10))} ${clock(data.current.time)}（当地）</span><span class="weather-wind">风速 ${numeric(data.current.wind_speed_10m,' m/s')}<span class="condition-detail-hint">详情</span></span>`;
    let planned;
    if(day)planned=`<strong>${shortDate(item.date)} · 到访当天预报</strong><p>${condition(day.weather_code)} · ${numeric(day.temperature_2m_min,'°')}–${numeric(day.temperature_2m_max,'°C')}</p><p>降水概率 ${numeric(day.precipitation_probability_max,'%')} · 最大阵风 ${numeric(day.wind_gusts_10m_max,' m/s')}</p><p>日出 ${clock(day.sunrise)} · 日落 ${clock(day.sunset)}</p>`;
    else planned=`<strong>${item.date?shortDate(item.date)+' · ':''}${item.date&&item.date<first?'到访日期已过去':'尚未进入预报范围'}</strong><p>当前可查看 ${shortDate(first)}–${shortDate(last)} 的预报。${item.date&&item.date<first?'此处不提供历史实况。':'临近出发时再查看当天预报。'}</p>`;
    const markup=`${stale?'<p class="weather-warning">更新未完成，以下为上次获取的数据，请留意日期。</p>':''}<p class="weather-location">${escape(item.stop.n)}</p><div class="weather-now"><span>${stale?'上次天气':'当前天气'} · ${shortDate(data.current.time.slice(0,10))} ${clock(data.current.time)}</span><strong>${numeric(data.current.temperature_2m,'°C')} <small>${condition(data.current.weather_code)}</small></strong><dl>${metric('体感',numeric(data.current.apparent_temperature,'°C'))}${metric('风速',numeric(data.current.wind_speed_10m,' m/s'))}${metric('阵风',numeric(data.current.wind_gusts_10m,' m/s'))}</dl></div><div class="weather-visit">${planned}</div><details class="weather-forecast" ${expanded?'open':''}><summary>未来 ${data.daily.length} 天预报</summary><div class="weather-table-scroll" tabindex="0" aria-label="逐日天气预报"><table><thead><tr><th scope="col">日期</th><th scope="col">天气 / 气温</th><th scope="col">降水概率</th><th scope="col">最大阵风</th></tr></thead><tbody>${data.daily.map(row=>`<tr${row.date===item.date?' class="weather-visit-day"':''}><th scope="row">${shortDate(row.date)}</th><td>${condition(row.weather_code)}<br>${numeric(row.temperature_2m_min,'°')}–${numeric(row.temperature_2m_max,'°')}</td><td>${numeric(row.precipitation_probability_max,'%')}</td><td>${numeric(row.wind_gusts_10m_max,' m/s')}</td></tr>`).join('')}</tbody></table></div></details><p class="weather-meta">获取于 ${new Date(data.fetchedAt).toLocaleString('zh-CN',{timeZone:data.timezone,hour12:false})} · ${escape(trip.timezoneLabel||'当地时间')}<br>当前天气为气象模型估算；预报会随更新变化。</p>`;
    if(window.TravelMotion)window.TravelMotion.patchMarkup(content,markup);
    else content.innerHTML=markup;
  }
  function briefMessage(message){
    const brief=document.querySelector('#weather-brief');
    if(brief)brief.innerHTML=`<span class="condition-eyebrow">天气</span><span class="condition-pending">${escape(message)}</span>`;
  }
  async function load(force=false) {
    const item=selected();
    panel.querySelector('#weather-place-name').textContent=item.stop.n.split(' / ')[0];
    controller?.abort();controller=null;const requestVersion=++version;
    lastAttempt=Date.now();lastFailed=false;
    refresh.hidden=!item.stop.ll;
    if(!item.stop.ll){content.replaceChildren();briefMessage('这个地点尚无天气');status.textContent='地点有了地图坐标，就能查看天气。';refresh.disabled=false;return;}
    const key=item.stop.ll.join(','),saved=previousWeather(key);
    if(navigator.onLine===false){if(saved)render({...saved,stale:true},item);else {content.replaceChildren();briefMessage('联网后可查看天气');}status.textContent=saved?'当前离线，显示上次天气，不是实时预报。':'当前离线，联网后会更新天气。';lastFailed=true;refresh.disabled=false;return;}
    if(saved&&!force&&Date.now()-Date.parse(saved.fetchedAt)<30*60*1000&&!saved.stale){render(saved,item);status.textContent='';refresh.disabled=false;return;}
    if(saved)render(saved,item);else {content.replaceChildren();briefMessage('正在获取天气…');}
    status.textContent='正在获取天气…';refresh.disabled=true;
    controller=new AbortController();const currentController=controller;
    const timer=setTimeout(()=>currentController.abort(),10000);
    try{
      const params=new URLSearchParams({trip:trip.slug,day:String(item.dayIndex),stop:String(item.stopIndex),revision:String(window.TravelRoutes?.state(trip.slug)?.revision||0)});
      const response=await fetch(`/api/weather?${params}`,{credentials:'same-origin',cache:'no-store',signal:currentController.signal});
      if(!response.ok)throw new Error('Weather unavailable');
      const data=await response.json();
      if(!data.current?.time||!Array.isArray(data.daily)||!data.daily.length||!Number.isFinite(Date.parse(data.fetchedAt)))throw new Error('Invalid weather');
      if(requestVersion!==version)return;
      cache.set(key,data);try{localStorage.setItem(weatherKey(key),JSON.stringify(data));}catch{}render(data,item);status.textContent=data.stale?'暂时无法获取新数据，可稍后重试。':'';lastFailed=Boolean(data.stale);
    }catch{
      if(requestVersion!==version)return;
      lastFailed=true;
      if(saved)render({...saved,stale:true},item);else briefMessage('暂时无法更新，展开重试');
      status.textContent='天气暂时无法更新，行程和地图仍可使用。请点击刷新重试。';
    }finally{
      clearTimeout(timer);if(requestVersion===version){controller=null;refresh.disabled=false;}
    }
  }
  function cancelLoading(){
    if(!controller)return;
    version++;controller.abort();controller=null;refresh.disabled=false;status.textContent='';
    const item=selected(),saved=item.stop.ll && previousWeather(item.stop.ll.join(','));
    if(saved)render(saved,item);else briefMessage('展开查看天气');
  }
  panel.addEventListener('toggle',()=>{if(panel.open)load();else cancelLoading();});
  window.addEventListener('pagehide',cancelLoading);
  window.addEventListener('online',()=>{if(panel.open)load();});
  select.addEventListener('change',()=>load());
  refresh.addEventListener('click',()=>load(true));
  document.addEventListener('travel:selection',event=>{
    const {dayIndex}=event.detail;
    if(!trip.days[dayIndex]?.s.length){cancelLoading();panel.hidden=true;return;}
    const wasHidden=panel.hidden;panel.hidden=false;
    const bedIndex=trip.days[dayIndex].s.map(s=>Boolean(s.bed)).lastIndexOf(true);
    const stopIndex=window.travelTrip && !window.travelTrip.selectedStop
      ? (bedIndex>=0?bedIndex:trip.days[dayIndex].s.length-1)
      : event.detail.stopIndex;
    const value=`${dayIndex}:${stopIndex}`;
    if([...select.options].some(option=>option.value===value)&&(select.value!==value||wasHidden)){
      select.value=value;panel.querySelector('#weather-place-name').textContent=selected().stop.n.split(' / ')[0];
      if(panel.open||window.travelTrip)load();
    }
  });
  // Only refresh an open, visible panel; failures require an explicit retry.
  setInterval(()=>{if(panel.open&&!document.hidden&&!lastFailed&&Date.now()-lastAttempt>=30*60*1000)load(true);},60000);
})();

}; if(window.travelRouteReady)window.travelRouteReady.then(start);else start(); })();
