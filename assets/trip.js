(() => { const start = () => {
const TRIP = window.TRIP;if(!TRIP)return;
const DAYS = TRIP.days;
const mobileMedia = window.matchMedia('(max-width: 768px)');
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const escapeHtml = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const categories = TRIP.destination?.categories || [];
const categoryName = (id) => categories.find(category => category.id === id)?.label || '沿途地点';
const allStops = DAYS.flatMap((day, dayIndex) => day.s.map((stop, stopIndex) => ({ ...stop, dayIndex, stopIndex })));
const places = [];
const placeById = new Map();
for (const stop of allStops) {
  const id = stop.placeId || `${stop.n}:${stop.ll?.join(',')||stop.id}`;
  let place = placeById.get(id);
  if (!place) {
    place = { ...stop, id, n: stop.placeName || stop.n, visits: [] };
    places.push(place);
    placeById.set(id, place);
  }
  place.visits.push(stop);
  stop.place = place;
}
const cachedDayPoints=DAYS.map(day=>day.s.flatMap(stop=>stop.ll?[stop.ll]:[]));
const fullRoutePoints=cachedDayPoints.flat();
const occurrence = (day, stop) => allStops.find(item => item.dayIndex === day && item.stopIndex === stop);
// Calendar dates come from the "M/D" prefix of each day label plus the trip year.
const dayDates = DAYS.map(day => { const m = day.d.match(/^(\d{1,2})\/(\d{1,2})/); return m ? `${TRIP.year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; });
function tripToday() {
  // ?today=YYYY-MM-DD previews any trip day before departure.
  const preview = new URLSearchParams(location.search).get('today');
  if (/^\d{4}-\d{2}-\d{2}$/.test(preview || '')) return preview;
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: TRIP.timezone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}
const todayIndex = () => dayDates.indexOf(tripToday());
const visitsLabel = (place) => [...new Set(place.visits.map(visit => visit.dayIndex + 1))].map(day => `第 ${day} 天`).join('、');

const availableCategories=categories.filter(category=>places.some(place=>place.category===category.id));
const mapRegions = Array.isArray(TRIP.mapRegions) ? TRIP.mapRegions : [];
const regionFor = ll => ll && mapRegions.find(r => ll[0]>=r.bounds[0][0] && ll[0]<=r.bounds[1][0] && ll[1]>=r.bounds[0][1] && ll[1]<=r.bounds[1][1]);
let mapScope = 'auto';
let currentDay = -1;
let selectedStop = null;
let currentPanel = 'itinerary';
let currentCategory = 'all';
let currentView = 'list';
let renderedCategory = null;
let lastAppliedUrl = '';
let savedListFocus = null;
const scrollPositions = { itinerary: { side: 0, page: 0 }, places: { side: 0, page: 0 } };
const saveScroll = () => { scrollPositions[currentPanel] = { side: $('#side').scrollTop, page: window.scrollY }; };
function restoreScroll() {
  $('#side').scrollTop = scrollPositions[currentPanel].side;
  if (mobileMedia.matches && currentView === 'list') window.scrollTo({ top: scrollPositions[currentPanel].page, behavior: 'instant' });
}

const mapElement = $('#map');
const map = window.L ? L.map('map', { scrollWheelZoom: true, zoomSnap: mapRegions.length ? 0.25 : 1 }).setView(allStops.find(s=>s.ll)?.ll||(TRIP.dynamic?[20,0]:[64,-19]), allStops.some(s=>s.ll)?7:2) : null;
const dayLayers = [];
const placeLayers = new Map();
let visibleLayers = new Set();
const focusLayer = map ? L.layerGroup() : null;
let focusMarker=null,markedStop=null;
let basemapStarted = false;
function ensureBasemap() {
  if (!map || basemapStarted || (mobileMedia.matches && currentView !== 'map')) return;
  basemapStarted = true;
  window.attachTravelBasemap(L, map, mapElement);
}
if (!map) {
  mapElement.classList.add('map-unavailable');
  mapElement.innerHTML = '<strong>地图暂时不可用</strong><span>行程和地点资料仍可查看，联网后刷新可重试地图。</span>';
}

function syncHash() {
  const params = new URLSearchParams();
  if (currentDay >= 0) params.set('day', String(currentDay + 1));
  else params.set('all', '1');
  if (selectedStop) {
    if (selectedStop.dayIndex !== currentDay) params.set('focusDay', String(selectedStop.dayIndex + 1));
    params.set('stop', String(selectedStop.stopIndex + 1));
  }
  params.set('view', currentView);
  if (currentPanel === 'places') params.set('panel', 'places');
  if (currentCategory !== 'all') params.set('category', currentCategory);
  if (mapRegions.length && mapScope !== 'auto') params.set('region', mapScope);
  const target = `${location.pathname}${location.search}#${params}`;
  if (`${location.pathname}${location.search}${location.hash}` !== target) history.pushState(null, '', target);
  lastAppliedUrl = location.href;
}

function setMobileView(view, { updateUrl = true, restore = true } = {}) {
  const next = view === 'map' ? 'map' : 'list';
  if (mobileMedia.matches && currentView === 'list' && next === 'map') {
    saveScroll();
    savedListFocus = document.activeElement;
  }
  const changed = currentView !== next;
  const revealingMap=mobileMedia.matches && next==='map' && document.body.dataset.mobileView!=='map';
  currentView = next;
  document.body.dataset.mobileView = currentView;
  const viewToggle = $('#view-toggle');
  if (viewToggle) {
    const label = currentView === 'map' ? (currentPanel === 'places' ? '返回地点列表' : '返回行程列表') : '打开地图';
    viewToggle.setAttribute('aria-label', label); viewToggle.title = label;
  }
  $$('.view-button').forEach(button => {
    const active = button.dataset.view === currentView;
    button.classList.toggle('on', active);
    button.setAttribute('aria-pressed', String(active));
    if (button.dataset.view === 'list') button.textContent = currentPanel === 'places' ? '地点列表' : '行程列表';
  });
  if (map && currentView === 'map' && (changed || revealingMap)) {
    map.invalidateSize({ pan: false });
    if(changed)drawMap({ fit: !selectedStop });
  }
  if (mobileMedia.matches && changed && restore) {
    if (currentView === 'list') {
      restoreScroll();
      if (savedListFocus?.isConnected) savedListFocus.focus({ preventScroll: true });
    } else window.scrollTo({ top: 0, behavior: 'instant' });
  }
  if (changed && mobileMedia.matches && restore) window.TravelMotion?.enter(currentView==='map'?mapElement:$('#side'),4);
  if (updateUrl) syncHash();
  ensureBasemap();
}

function showMapLayers(layers){
  const next=new Set(layers);
  for(const layer of visibleLayers)if(!next.has(layer))map.removeLayer(layer);
  for(const layer of next)if(!visibleLayers.has(layer))layer.addTo(map);
  visibleLayers=next;
}
function filteredPlaces() { return places.filter(place => currentCategory === 'all' || place.category === currentCategory); }
function popupFor(stop) {
  return `<span class="pill">${escapeHtml(visitsLabel(stop.place))} · ${escapeHtml(categoryName(stop.category))}</span><b>${escapeHtml(stop.place.n)}</b>${escapeHtml(stop.x)}`;
}
function renderFocus({ pan = false } = {}) {
  if(markedStop!==selectedStop && focusMarker){
    map.removeLayer(focusLayer);focusLayer.clearLayers();focusMarker=null;
  }
  markedStop=selectedStop;
  if(!selectedStop)return;
  $('#map-selection').textContent = `${selectedStop.place.n} · ${visitsLabel(selectedStop.place)}`;
  if(!map)return;
  if(!selectedStop.ll){$('#map-selection').textContent+=' · 位置待确认';return;}
  if(!focusMarker){
    focusMarker=L.circleMarker(selectedStop.ll,{radius:10,color:'#181a3d',weight:3,fillColor:'#fff',fillOpacity:1}).addTo(focusLayer);
    focusMarker.bindPopup(popupFor(selectedStop));focusLayer.addTo(map);
  }else focusMarker.bringToFront?.();
  if(pan)map.setView(selectedStop.ll,mapRegions.length?14:11,{animate:!!window.TravelMotion && !window.TravelMotion.prefersReducedMotion()});
  focusMarker.openPopup();
}
function drawMap({ fit = true } = {}) {
  let points;
  if (currentPanel === 'places') {
    const results = filteredPlaces();
    $('#map-selection').textContent = `整趟旅行 · ${currentCategory === 'all' ? '全部地点' : categoryName(currentCategory)} · ${results.length} 处`;
    points = results.map(place => place.ll).filter(Boolean);
    if(map)showMapLayers(currentCategory==='all'?placeLayers.values():placeLayers.has(currentCategory)?[placeLayers.get(currentCategory)]:[]);
  } else {
    $('#map-selection').textContent = currentDay < 0 ? `${TRIP.shortTitle} · 完整路线` : `第 ${currentDay + 1} 天 · ${DAYS[currentDay].t}`;
    points = currentDay<0?fullRoutePoints:cachedDayPoints[currentDay];
    if(map)showMapLayers(currentDay<0?dayLayers:[dayLayers[currentDay]]);
  }
  // Multi-destination trips open on the main destination instead of spanning an ocean.
  let region = null;
  if (mapRegions.length && mapScope !== 'all') {
    region = mapRegions.find(r=>r.id===mapScope);
    if (!region && currentDay < 0) region = mapRegions[0];
    if(!region){
      const counts=new Map();
      for(const point of points){const id=regionFor(point)?.id;counts.set(id,(counts.get(id)||0)+1);}
      region=mapRegions.reduce((best,item)=>(counts.get(item.id)||0)>(counts.get(best.id)||0)?item:best);
    }
    const local = points.filter(p=>regionFor(p)?.id===region?.id);
    if (local.length) points=local;
    else region=null;
  }
  if (region && currentPanel === 'itinerary' && currentDay < 0) $('#map-selection').textContent = `${region.label} · 全部路线`;
  document.querySelectorAll('[data-map-region]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mapRegion===(region?.id||'all'))));
  if (map && fit && points.length) map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [40, mapRegions.length ? 60 : 40], paddingBottomRight: [40, mapRegions.length ? 75 : 40], maxZoom: mapRegions.length ? 14 : 11, animate: !!window.TravelMotion && !window.TravelMotion.prefersReducedMotion() });
  renderFocus();
}

let highlightedStop=null,highlightedPlace=null;
const placeCards=new Map();
function highlight(element,selected){
  if(!element)return;
  element.classList.toggle('is-selected',selected);
  if(selected)element.setAttribute('aria-current','location');
  else element.removeAttribute('aria-current');
}
function updateSelection() {
  document.dispatchEvent(new CustomEvent('travel:selection', { detail: { dayIndex: selectedStop?.dayIndex ?? Math.max(0, currentDay), stopIndex: selectedStop?.stopIndex ?? 0 } }));
  $('#overviewchip').setAttribute('aria-pressed', String(currentDay < 0));
  $('#itinerary-title').textContent = currentDay < 0 ? '每日安排' : `第 ${currentDay + 1} 天的安排`;
  $$('.dayrow').forEach((row, index) => {
    const hidden=currentDay>=0 && index!==currentDay;
    if(row.hidden!==hidden)row.hidden=hidden;
    const active = index === currentDay || (currentDay < 0 && index === selectedStop?.dayIndex);
    row.classList.toggle('on', active);
    const head=row.querySelector('.dayhead');
    if(head.getAttribute('aria-expanded')!==String(active))head.setAttribute('aria-expanded',String(active));
  });
  $$('.daychip').forEach((chip, index) => {
    chip.classList.toggle('on', index === currentDay);
    const pressed=String(index===currentDay);
    if(chip.getAttribute('aria-pressed')!==pressed)chip.setAttribute('aria-pressed',pressed);
  });
  // Reveal the selected date horizontally without moving the reader's place in the page.
  const selectedChip = $$('.daychip')[currentDay], dateStrip = $('#daychips');
  if (selectedChip) {
    const chipBounds = selectedChip.getBoundingClientRect(), stripBounds = dateStrip.getBoundingClientRect();
    if (chipBounds.left < stripBounds.left) dateStrip.scrollLeft -= stripBounds.left - chipBounds.left;
    else if (chipBounds.right > stripBounds.right) dateStrip.scrollLeft += chipBounds.right - stripBounds.right;
  }
  const nextStop=selectedStop?document.querySelector('.stop[data-day="'+selectedStop.dayIndex+'"][data-stop="'+selectedStop.stopIndex+'"]'):null;
  const nextPlace=selectedStop?placeCards.get(selectedStop.place.id):null;
  if(highlightedStop!==nextStop){highlight(highlightedStop,false);highlight(nextStop,true);highlightedStop=nextStop;}
  if(highlightedPlace!==nextPlace){highlight(highlightedPlace,false);highlight(nextPlace,true);highlightedPlace=nextPlace;}
  const outsideDay = selectedStop && currentDay >= 0 && selectedStop.dayIndex !== currentDay;
  $('#selection-context').hidden = !outsideDay;
  if (outsideDay) {
    $('#selection-context').innerHTML = `<span>已定位：${escapeHtml(selectedStop.place.n)}（${escapeHtml(visitsLabel(selectedStop.place))}）</span><button type="button" id="open-selected-day">查看第 ${selectedStop.dayIndex + 1} 天行程</button>`;
    $('#open-selected-day').addEventListener('click', () => visitDay(selectedStop));
  }
}

function showDay(dayIndex, { updateUrl = true, resetScroll = true, scope = 'auto' } = {}) {
  const previous=$('.daychip.on') || $('#overviewchip');
  mapScope = scope;
  currentDay = dayIndex;
  selectedStop = null;
  updateSelection();
  drawMap();
  window.TravelMotion?.switchDay(previous,$$('.daychip')[currentDay] || $('#overviewchip'),$$('.dayrow')[currentDay]);
  if (resetScroll) {
    scrollPositions.itinerary = { side: 0, page: 0 };
    if (currentPanel === 'itinerary') restoreScroll();
  }
  if (updateUrl) syncHash();
}
function showAll() { showDay(-1); }
function showStop(dayIndex, stopIndex, { switchView = true, updateUrl = true } = {}) {
  const stop = occurrence(dayIndex, stopIndex);
  if (!stop) return;
  selectedStop = stop;
  updateSelection();
  // Locating never changes day/category, rebuilds cards, or replaces route layers.
  if (switchView && stop.ll && map && mobileMedia.matches) setMobileView('map', { updateUrl: false });
  renderFocus({ pan: true });
  if (updateUrl) syncHash();
}

document.querySelector('#route-loading')?.remove();
DAYS.forEach((day, dayIndex) => {
  const group = map ? L.layerGroup() : null;
  if (map) {
    // Missing coordinates split only that gap, never suppress the rest of the day.
    let segment=[];
    const flush=()=>{if(segment.length>1)L.polyline(segment,{color:day.c,weight:3.5,opacity:.85}).addTo(group);segment=[];};
    for(const stop of day.s){
      if(!stop.ll){flush();continue;}
      const previous=segment.at(-1),from=regionFor(previous),to=regionFor(stop.ll);
      if(from&&to&&from.id!==to.id){
        flush();
        L.polyline([previous,stop.ll],{color:day.c,weight:2,opacity:.55,dashArray:'8 8'}).addTo(group);
      }
      segment.push(stop.ll);
    }
    flush();
    day.s.forEach((stop, stopIndex) => {
      if(!stop.ll)return;
      L.circleMarker(stop.ll, { radius: stop.bed ? 9 : 6.5, color: '#fff', weight: 2, fillColor: stop.bed ? '#b8651a' : day.c, fillOpacity: 1 })
        .addTo(group).on('click', () => showStop(dayIndex, stopIndex, { switchView: false }));
    });
  }
  dayLayers.push(group);
  const row = document.createElement('section');
  row.className = 'dayrow';
  row.innerHTML = `<button type="button" class="dayhead" aria-expanded="false" aria-controls="stops-${dayIndex}"><span class="day-no" style="--day-color:${day.c}" aria-hidden="true">${String(dayIndex + 1).padStart(2, '0')}</span><span class="dmeta"><span class="dtitle">${escapeHtml(day.t)}</span><span class="dsub">${escapeHtml(day.d)} · ${day.s.length} 次停靠</span></span><span class="dkm">${escapeHtml(day.km)}</span></button><div class="stops" id="stops-${dayIndex}">${day.s.map((stop, stopIndex) => `<button type="button" class="stop" data-day="${dayIndex}" data-stop="${stopIndex}" aria-label="查看第 ${dayIndex + 1} 天第 ${stopIndex + 1} 站：${escapeHtml(stop.n)}"><span class="stop-index">${String(stopIndex + 1).padStart(2, '0')}</span><span class="stop-copy"><b>${stop.bed ? '🛏 ' : ''}${escapeHtml(stop.n)}</b><span class="stop-note">${escapeHtml(stop.x)}${stop.address?' · '+escapeHtml(stop.address):''}${!stop.ll?' · 地图位置待确认':''}</span></span><span class="stop-arrow" aria-hidden="true">↗</span></button><div class="stop-tools" data-tools-day="${dayIndex}" data-tools-stop="${stopIndex}"></div>`).join('')}</div>`;
  row.querySelector('.dayhead').addEventListener('click', () => {
    const expanded=row.querySelector('.dayhead').getAttribute('aria-expanded')==='true';
    showDay(expanded?-1:dayIndex,{resetScroll:false});
    row.querySelector('.dayhead').focus({preventScroll:true});
    window.TravelMotion?.safeScrollIntoView(row.querySelector('.dayhead'),{block:'nearest'});
  });
  row.querySelectorAll('.stop').forEach(button => button.addEventListener('click', () => showStop(Number(button.dataset.day), Number(button.dataset.stop))));
  $('#daylist').appendChild(row);
  const chip = document.createElement('button');
  chip.type = 'button'; chip.className = 'daychip';
  const shortDate = day.d.split(' ')[0], weekday = day.d.match(/周(.)/)?.[1] || '';
  chip.setAttribute('aria-label', `${shortDate} 第 ${dayIndex + 1} 天${dayIndex === todayIndex() ? ' 今天' : ''}`);
  chip.innerHTML = `<small class="chip-weekday">${escapeHtml(weekday)}</small><span>${escapeHtml(shortDate.split('/').pop())}</span><small class="chip-day">${dayIndex === todayIndex() ? '今天' : `第 ${dayIndex + 1} 天`}</small>`;
  if (dayIndex === todayIndex()) chip.classList.add('is-today');
  chip.addEventListener('click', () => {if(currentDay!==dayIndex || selectedStop)showDay(dayIndex);});
  $('#daychips').appendChild(chip);
});
const dateKeydown = event => {
  const buttons = [$('#overviewchip'), ...$$('.daychip')];
  const index = buttons.indexOf(event.target);
  if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
  buttons[next].click();
  buttons[next].focus({preventScroll:true});
};
$('.day-navigation').addEventListener('keydown', dateKeydown);
$('#overviewchip').addEventListener('keydown', dateKeydown);
if (map) places.forEach(place => {
  if(!place.ll)return;
  const marker = L.circleMarker(place.ll, { radius: place.bed ? 9 : 6.5, color: '#fff', weight: 2, fillColor: '#50588e', fillOpacity: 1 });
  marker.on('click', () => locatePlace(place, false));
  if(!placeLayers.has(place.category))placeLayers.set(place.category,L.layerGroup());
  placeLayers.get(place.category).addLayer(marker);
});

function locatePlace(place, switchView = true) {
  const visit = place.visits.find(v => v.dayIndex === selectedStop?.dayIndex && v.stopIndex === selectedStop?.stopIndex)
    || place.visits.find(v => v.dayIndex === currentDay) || place.visits[0];
  showStop(visit.dayIndex, visit.stopIndex, { switchView });
}
function visitDay(stop) {
  currentDay = stop.dayIndex;
  selectedStop = stop;
  scrollPositions.itinerary = { side: 0, page: 0 };
  setPanel('itinerary', { updateUrl: false });
  setMobileView('list', { updateUrl: false, restore: false });
  restoreScroll();
  $(`.stop[data-day="${stop.dayIndex}"][data-stop="${stop.stopIndex}"]`)?.focus({ preventScroll: true });
  syncHash();
}
function renderPlaces() {
  if (renderedCategory === currentCategory) return;
  renderedCategory = currentCategory;
  const results = filteredPlaces();
  $$('[data-category]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.category === currentCategory)));
  $('#place-count').textContent = `整趟旅行 · ${currentCategory === 'all' ? '全部类型' : categoryName(currentCategory)} · ${results.length} 个地点`;
  $('#place-list').innerHTML = results.map(place => `<article class="place-card" data-place-id="${escapeHtml(place.id)}">
    ${place.image ? `<img src="${escapeHtml(place.image)}" alt="${escapeHtml(place.imageAlt)}" loading="lazy" width="900" height="600">` : ''}
    <div class="place-card-copy"><span class="place-meta">${escapeHtml(categoryName(place.category))} · 安排于${escapeHtml(visitsLabel(place))}</span><h3>${escapeHtml(place.n)}</h3>
    ${place.visits.length === 1 ? `<p>${escapeHtml(place.x)}</p>` : place.visits.map(visit => `<details class="visit-note"><summary>第 ${visit.dayIndex + 1} 天 · ${escapeHtml(DAYS[visit.dayIndex].d)}</summary><p>${escapeHtml(visit.x)}</p></details>`).join('')}
    <div class="place-actions">${map && place.ll ? `<button type="button" data-locate-place="${escapeHtml(place.id)}" aria-label="在地图中查看：${escapeHtml(place.n)}">在地图中查看 ↗</button>` : place.ll ? '<span class="map-unavailable-inline">地图暂不可用，行程资料仍可查看</span>' : '<span class="map-unavailable-inline">位置待确认</span>'}
    ${place.visits.map(visit => `<button type="button" data-visit-day="${visit.dayIndex}" data-visit-stop="${visit.stopIndex}">查看第 ${visit.dayIndex + 1} 天行程</button>`).join('')}</div>
    ${place.credit ? `<p class="place-photo-credit">摄影：<a href="${escapeHtml(place.source)}" target="_blank" rel="noreferrer">${escapeHtml(place.credit)}</a> · <a href="/assets/photo-credits.html" target="_blank" rel="noreferrer">照片许可</a></p>` : ''}</div></article>`).join('') || '<p class="empty-places">这趟旅行没有安排这类地点，可切换其他类型查看。</p>';
  placeCards.clear();
  for(const card of $$('.place-card'))placeCards.set(card.dataset.placeId,card);
  $$('[data-locate-place]').forEach(button => button.addEventListener('click', () => locatePlace(placeById.get(button.dataset.locatePlace))));
  $$('[data-visit-day]').forEach(button => button.addEventListener('click', () => visitDay(occurrence(Number(button.dataset.visitDay), Number(button.dataset.visitStop)))));
}
function setPanel(panel, { updateUrl = true, restore = true } = {}) {
  const next = panel === 'places' ? 'places' : 'itinerary';
  const changed = currentPanel !== next;
  if (changed && (!mobileMedia.matches || currentView === 'list')) saveScroll();
  currentPanel = next;
  const searching = currentPanel === 'places';
  $('#place-browser').open = searching;
  $('#place-browser > summary').firstChild.textContent = searching ? '返回每日安排 ' : '查找沿途地点 ';
  $('#places-panel').hidden = !searching;
  $('#itinerary-panel').hidden = searching;
  $('.day-navigation').hidden = searching;
  $('.route-context').hidden = searching;
  document.body.dataset.browsePanel = currentPanel;
  if(searching)renderPlaces();
  updateSelection();
  setMobileView(currentView, { updateUrl: false, restore: false });
  drawMap({ fit: !selectedStop });
  if (changed && restore) {
    restoreScroll();
    window.TravelMotion?.enter(searching?$('#places-panel'):$('#itinerary-panel'),4);
  }
  if (updateUrl) syncHash();
}

$('#unique-place-total').textContent = `${places.length} 个地点`;
$('#category-filters').innerHTML = [{ id: 'all', label: '全部' }, ...availableCategories].map(category => `<button type="button" data-category="${escapeHtml(category.id)}" aria-pressed="${category.id === 'all'}">${escapeHtml(category.label)}</button>`).join('');
$$('[data-category]').forEach(button => button.addEventListener('click', () => {
  if(currentCategory===button.dataset.category)return;
  currentCategory = button.dataset.category;
  selectedStop = null;
  renderPlaces(); updateSelection(); drawMap(); syncHash();
  window.TravelMotion?.enter($('#place-list'),3);
}));
$('#category-filters').hidden=availableCategories.length<2;
$('#place-browser').addEventListener('toggle', (event) => {
  if (!event.currentTarget.isConnected) return;
  const next = event.currentTarget.open ? 'places' : 'itinerary';
  if (next !== currentPanel) setPanel(next);
});
$('#place-browser > summary').addEventListener('click', (event) => {
  event.preventDefault();
  setPanel(currentPanel === 'places' ? 'itinerary' : 'places');
});
$('#overviewchip').addEventListener('click', showAll);
if(map && mapRegions.length){
  document.querySelector('#wrap').classList.add('has-map-regions');
  const controls=document.createElement('div');controls.className='map-region-controls';controls.setAttribute('role','group');controls.setAttribute('aria-label','地图范围');
  controls.innerHTML=[...mapRegions,{id:'all',label:'完整旅程'}].map(r=>`<button type="button" data-map-region="${escapeHtml(r.id)}" aria-pressed="false">${escapeHtml(r.label)}</button>`).join('');
  controls.addEventListener('click',event=>{event.stopPropagation();const b=event.target.closest('[data-map-region]');if(b)showDay(-1,{scope:b.dataset.mapRegion});});
  mapElement.appendChild(controls);L.DomEvent?.disableClickPropagation(controls);L.DomEvent?.disableScrollPropagation(controls);
  $('.map-note small').textContent='实线为游览顺序，虚线为跨地区交通；不代表实际道路。';
}
$$('.view-button').forEach(button => button.addEventListener('click', () => setMobileView(button.dataset.view)));
$('#view-toggle')?.addEventListener('click', () => setMobileView(currentView === 'map' ? 'list' : 'map'));
mobileMedia.addEventListener('change', () => { if (map) window.setTimeout(() => { map.invalidateSize(); ensureBasemap(); }, 80); });
if (typeof ResizeObserver === 'function') {
  if(map)new ResizeObserver(entries=>{if(entries[0].contentRect.width>0)map.invalidateSize({pan:false});}).observe(mapElement);
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--viewbar-height', `${$('.mobilebar').getBoundingClientRect().height}px`);
  }).observe($('.mobilebar'));
}
function restoreLocation() {
  if (lastAppliedUrl === location.href) return;
  const params = new URLSearchParams(location.hash.slice(1));
  mapScope = params.get('region')==='all'||mapRegions.some(r=>r.id===params.get('region')) ? params.get('region') : 'auto';
  const day = Number(params.get('day')) - 1;
  currentDay = Number.isInteger(day) && day >= 0 && day < DAYS.length ? day : -1;
  // Unqualified links open on today during the trip, or day one before departure.
  // Explicit dates, all=1, and place searches retain their independent URL state.
  if (!params.has('day') && !params.has('all') && !params.has('stop') && !params.has('panel')) {
    if (todayIndex() >= 0) currentDay = todayIndex();
    else if (!mapRegions.length && dayDates[0] && tripToday() < dayDates[0]) currentDay = 0;
  }
  const focusDay = params.has('focusDay') ? Number(params.get('focusDay')) - 1 : currentDay;
  selectedStop = occurrence(focusDay, Number(params.get('stop')) - 1) || null;
  currentCategory = availableCategories.some(category => category.id === params.get('category')) ? params.get('category') : 'all';
  currentView = map && params.get('view') === 'map' ? 'map' : 'list';
  setPanel(params.get('panel'), { updateUrl: false, restore: false });
  setMobileView(currentView, { updateUrl: false, restore: false });
  if (selectedStop) renderFocus({ pan: true });
  lastAppliedUrl = location.href;
}
document.querySelector('.route-context > span').textContent=`${DAYS.length} 天 · ${allStops.length} 次停靠`;
window.travelTrip = { days: DAYS, dayDates, allStops, today: tripToday, todayIndex, showDay, showStop, showAll, get currentDay() { return currentDay; }, get selectedStop() { return selectedStop; } };
window.addEventListener('hashchange', restoreLocation);
window.addEventListener('popstate', restoreLocation);
restoreLocation();
document.dispatchEvent(new CustomEvent('travel:ready'));

ensureBasemap();

}; if(window.travelRouteReady)window.travelRouteReady.then(start);else start(); })();
