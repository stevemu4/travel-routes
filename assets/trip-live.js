(() => { const start = () => {
/* On-the-road layer for a route page. Everything here degrades to nothing: the itinerary, map and
   offline shell in trip.js keep working if this file, the account service or the network is unavailable. */
(() => {
  const trip = window.TRIP, page = window.travelTrip, time = window.TravelTime, store = window.travelKitStore;
  if (!trip || !page || !time) return;
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const zone = trip.timezone || 'UTC';
  const isTransit = trip.travelMode === 'transit';
  const legWord = trip.travelMode === 'driving' || !trip.travelMode ? '车程' : '路程';
  const stopKey = (dayIndex, stopIndex) => page.days[dayIndex].s[stopIndex].id;
  const planKey = dayIndex => `travel-plan:v1:${trip.slug}:${dayIndex}${window.TravelRoutes?.state(trip.slug)?.revision?':r'+window.TravelRoutes.state(trip.slug).revision:''}`;

  // ── Sun ──────────────────────────────────────────────────────────────────
  function sunFor(dayIndex) {
    const date = page.dayDates[dayIndex], day = page.days[dayIndex];
    if (!date) return null;
    // The evening matters most, so daylight is computed where the day ends.
    const ll = day.s[day.s.length - 1]?.ll;if(!ll)return null;const sun = time.sunTimes(ll[0], ll[1], date);
    if (!sun || sun.polar) return null;
    return { sunrise: time.localMinutes(sun.sunrise, zone), sunset: time.localMinutes(sun.sunset, zone) };
  }

  // ── Navigation hand-off ──────────────────────────────────────────────────
  function mapLinks(stop) {
    if(!stop.ll)return `<a href="${esc(stop.mapUrl||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(stop.address||stop.n))}" target="_blank" rel="noreferrer">在地图中确认地点 ↗</a>`;
    const [lat, lng] = stop.ll, mode = trip.travelMode === 'transit' ? 'transit' : trip.travelMode === 'walking' ? 'walking' : 'driving';
    const apple = { driving: 'd', transit: 'r', walking: 'w' }[mode];
    return `<a href="https://www.google.com/maps/dir/?api=1&amp;destination=${lat},${lng}&amp;travelmode=${mode}" target="_blank" rel="noreferrer" aria-label="用 Google 地图导航到${esc(stop.n)}">导航 · Google</a><a href="https://maps.apple.com/?daddr=${lat},${lng}&amp;dirflg=${apple}" target="_blank" rel="noreferrer" aria-label="用 Apple 地图导航到${esc(stop.n)}">Apple</a>`;
  }

  // ── Per-stop tools: navigation, visited, members-only notes ───────────────
  const renderedStops=new WeakMap();
  function renderTools() {
    const visits = new Map((store ? store.live('visits') : []).map(item => [item.id, item]));
    const notes = store ? store.live('pack') : [],notesByStop=new Map();
    const context=store?.state;
    for(const note of notes){
      if(!notesByStop.has(note.stopKey))notesByStop.set(note.stopKey,[]);
      notesByStop.get(note.stopKey).push(note);
    }
    document.querySelectorAll('.stop-tools').forEach(box => {
      const dayIndex = Number(box.dataset.toolsDay), stopIndex = Number(box.dataset.toolsStop), key = stopKey(dayIndex, stopIndex);
      const stop = page.days[dayIndex].s[stopIndex], visit = visits.get(key), mine = notesByStop.get(key)||[];
      const fingerprint=JSON.stringify([visit,mine,context?.group?.id,context?.identity?.id]);
      if(renderedStops.get(box)===fingerprint)return;
      renderedStops.set(box,fingerprint);
      const when = visit ? new Date(visit.at).toLocaleString('zh-CN', { timeZone: zone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
      box.innerHTML = `${mine.map(note => `<div class="private-note"><span>${context?.group ? '仅当前同行组可见' : '仅此设备的个人草稿'}</span><b>${esc(note.title)}</b><p>${esc(note.body)}</p></div>`).join('')}
        <div class="stop-tool-row">${mapLinks(stop)}${store ? `<button type="button" data-visit="${key}" aria-pressed="${Boolean(visit)}">${visit ? '✓ 去过了' : '标记去过'}</button>` : ''}${stop.bed && store ? `<a href="/kit/?trip=${esc(trip.slug)}&amp;stop=${key}#pack">${mine.length ? '编辑入住信息' : '添加入住信息'}</a>` : ''}</div>
        ${visit ? `<p class="visit-line">${esc(when)}${visit.by ? ' · ' + esc(visit.by) : ''}${visit.note ? ' · ' + esc(visit.note) : ''} <button type="button" data-visit-note="${key}">${visit.note ? '改备注' : '加一句话'}</button></p>` : ''}`;
    });
  }
  document.addEventListener('click', event => {
    const toggle = event.target.closest('[data-visit]'), noteButton = event.target.closest('[data-visit-note]');
    if (!store || (!toggle && !noteButton)) return;
    const key = (toggle || noteButton).dataset.visit || noteButton.dataset.visitNote;
    const existing = store.live('visits').find(item => item.id === key);
    try {
      if (toggle && existing) store.remove('visits', key);
      else if (toggle) store.upsert('visits', { id: key, at: new Date().toISOString(), note: '', by: store.state.identity?.name || '' });
      else if (existing) {
        const parent=noteButton.closest('.visit-line');
        const open=parent.querySelector('form');
        if(open){open.remove();return;}
        const form=document.createElement('form'),input=document.createElement('input'),save=document.createElement('button');
        form.className='visit-note-form';input.maxLength=200;input.value=existing.note||'';
        input.setAttribute('aria-label','到访备注');save.type='submit';save.textContent='保存';
        form.append(input,save);parent.append(form);input.focus();
        window.TravelMotion?.animate(form,[{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'none'}]);
        form.onkeydown=e=>{if(e.key==='Escape'){form.remove();noteButton.focus();}};
        form.onsubmit=e=>{e.preventDefault();try{store.upsert('visits',{...existing,note:input.value.trim()});form.remove();}catch(error){window.TravelMotion.showUndoToast(error.message);}};
      }
    } catch (error) { window.TravelMotion.showUndoToast(error.message); }
  });

  // ── Daylight timeline ─────────────────────────────────────────────────────
  function readPlan(dayIndex) {
    try { const saved = JSON.parse(localStorage.getItem(planKey(dayIndex)) || 'null'); if (saved && typeof saved === 'object') return { start: time.parseClock(saved.start) === null ? null : saved.start, skipped: Array.isArray(saved.skipped) ? saved.skipped.filter(Number.isInteger) : [] }; } catch {}
    return { start: null, skipped: [] };
  }
  function writePlan(dayIndex, plan) { try { if (!plan.start && !plan.skipped.length) localStorage.removeItem(planKey(dayIndex)); else localStorage.setItem(planKey(dayIndex), JSON.stringify(plan)); } catch {} }
  function renderTimeline() {
    const box = $('#day-timeline'), dayIndex = page.currentDay;
    if (!box) return;
    if (dayIndex < 0 || !page.days[dayIndex].s.length) { box.hidden = true; return; }
    const day = page.days[dayIndex], plan = readPlan(dayIndex), sun = sunFor(dayIndex);
    const line = time.buildTimeline(day, { start: plan.start, skipped: plan.skipped, sunrise: sun?.sunrise, sunset: sun?.sunset });
    if(day.s.some((s,i)=>i>0&&!Number.isInteger(s.drive))){box.hidden=false;box.innerHTML=`<div class="tl-head"><h3>时间轴</h3><span>路程待确认</span></div><p class="tl-note">地点或顺序已调整。确认各段路程后，再计算到达时间。</p>`;return;}
    if (!line.timed) { box.hidden = true; return; }
    const lastName = day.s[day.s.length - 1].n, end = time.formatClock(line.end);
    let tone = 'ok', summary;
    if (isTransit) summary = `按此安排约 ${end} 到「${esc(lastName)}」。实际车次与候车时间以当天信息为准。`;
    else if (line.margin === null) summary = `按此安排 ${end} 到「${esc(lastName)}」。`;
    else if (line.margin >= 60) summary = `按此安排 ${end} 到「${esc(lastName)}」，日落前还有 ${time.formatDuration(line.margin)}。`;
    else if (line.margin >= 0) { tone = 'tight'; summary = `预计 ${end} 到「${esc(lastName)}」，距日落约 ${time.formatDuration(line.margin)}。`; }
    else {
      tone = 'late';
      summary = `预计 ${end} 才到「${esc(lastName)}」，比日落晚 ${time.formatDuration(-line.margin)}${line.darkDrive ? `，其中约 ${time.formatDuration(line.darkDrive)} 是天黑后的${legWord}` : ''}。`;
      if (line.suggestions.length) summary += ` 跳过${line.suggestions.map(index => `「${esc(day.s[index].n)}」`).join('')}可省 ${time.formatDuration(line.suggestions.reduce((n, index) => n + line.rows[index].stay, 0))}${line.resolved ? '' : '，仍然不够，还需要提前出发'}。`;
      else summary += ' 这一天没有标为可选的站，只能提前出发或缩短停留。';
    }
    const closed = line.rows.filter(row => row.afterClose).map(row => `到「${esc(day.s[row.index].n)}」时已过 ${time.formatClock(row.close)}`);
    box.hidden = false;
    box.innerHTML = `<div class="tl-head"><h3>时间轴</h3><span>${sun ? `日出 ${time.formatClock(sun.sunrise)} · 日落 ${time.formatClock(sun.sunset)}` : '今日无日出日落数据'}</span></div>
      <ol class="tl-rows">${line.rows.map(row => {
        const stop = day.s[row.index], last = row.index === day.s.length - 1;
        if (row.skipped) return `<li class="tl-row is-skipped"><span class="tl-time">已跳过</span><span class="tl-name">${esc(stop.n)}</span><button type="button" data-skip="${row.index}" aria-pressed="true">恢复</button></li>`;
        const flags = [!isTransit && row.afterSunset ? '天黑后到' : '', row.afterClose ? '已关闭' : '', !isTransit && row.beforeSunrise ? '日出前到' : ''].filter(Boolean);
        return `<li class="tl-row${flags.length ? ' is-flagged' : ''}"><span class="tl-time">${time.formatClock(row.arrive)}${row.stay ? '–' + time.formatClock(row.leave) : ''}</span><span class="tl-name">${stop.bed ? '🛏 ' : ''}${esc(stop.n)}${row.optional ? ' <em>可选</em>' : ''}${flags.map(flag => ` <strong>${flag}</strong>`).join('')}<small>${row.drive ? `${legWord} ${time.formatDuration(row.drive)}` : row.index===0?'起点':'接续安排'}${row.stay ? ` · 停留 ${time.formatDuration(row.stay)}` : ''}</small></span>${last || !row.stay ? '' : `<button type="button" data-skip="${row.index}" aria-pressed="false">跳过</button>`}</li>`;
      }).join('')}</ol>
      <details class="timeline-settings" ${tone !== 'ok' || closed.length ? 'open' : ''}><summary>出发时间与路程估算</summary>
      <div class="tl-start"><div class="tl-start-label"><label for="tl-start">出发时间</label><span class="tl-step-hint" id="tl-step-hint">每次 15 分钟</span></div><div class="time-stepper"><button type="button" data-shift="-15" aria-label="提前 15 分钟"><span class="step-symbol" aria-hidden="true">−</span><span class="step-mobile" aria-hidden="true">−15 分</span></button><input type="time" id="tl-start" step="900" aria-describedby="tl-step-hint" value="${time.formatClock(line.start)}"><button type="button" data-shift="15" aria-label="推迟 15 分钟"><span class="step-symbol" aria-hidden="true">+</span><span class="step-mobile" aria-hidden="true">+15 分</span></button></div>${plan.start || plan.skipped.length ? '<button type="button" data-plan-reset>恢复原计划</button>' : ''}</div>
      <p class="tl-summary tl-${tone}" role="status">${summary}${closed.length ? ' ⚠️ ' + closed.join('；') + '。' : ''}</p>
      ${tone === 'late' && line.suggestions.length ? '<button type="button" class="tl-apply" data-apply-suggestions>按建议跳过这些站</button>' : ''}
      </details>
      <p class="tl-note">${isTransit ? '路程与停留时长为规划估算，已列出的用餐和候车计入停留；实际车次与延误以当天信息为准' : `${legWord}与停留时长为规划估算，未计入加油、吃饭和路况`}；跳过一站只扣停留时间，${legWord}按不变保守计算。调整只保存在此设备。</p>`;
  }
  $('#day-timeline')?.addEventListener('click', event => {
    const dayIndex = page.currentDay; if (dayIndex < 0) return;
    const plan = readPlan(dayIndex), day = page.days[dayIndex], target = event.target.closest('button'); if (!target) return;
    if (target.dataset.shift) plan.start = time.formatClock(Math.max(0, Math.min(1425, (time.parseClock(plan.start) ?? time.parseClock(day.start) ?? 510) + Number(target.dataset.shift))));
    else if (target.dataset.skip !== undefined) { const index = Number(target.dataset.skip); plan.skipped = plan.skipped.includes(index) ? plan.skipped.filter(item => item !== index) : [...plan.skipped, index]; }
    else if (target.hasAttribute('data-plan-reset')) { plan.start = null; plan.skipped = []; }
    else if (target.hasAttribute('data-apply-suggestions')) { const sun = sunFor(dayIndex); plan.skipped = [...new Set([...plan.skipped, ...time.buildTimeline(day, { start: plan.start, skipped: plan.skipped, sunset: sun?.sunset }).suggestions])]; }
    else return;
    const settingsOpen = $('.timeline-settings')?.open;
    const keepFocus = document.activeElement === target;
    writePlan(dayIndex, plan); renderTimeline(); renderToday();
    if (settingsOpen) $('.timeline-settings').open = true;
    if(keepFocus){
      const attr=target.dataset.shift?'shift':target.hasAttribute('data-skip')?'skip':null;
      const next=attr?$('#day-timeline').querySelector('[data-'+attr+'="'+target.dataset[attr]+'"]'):$('#tl-start');
      next?.focus({preventScroll:true});
    }
    if(target.hasAttribute('data-skip'))window.TravelMotion?.enter($('#day-timeline [data-skip="'+target.dataset.skip+'"]')?.closest('.tl-row'),3);
  });
  $('#day-timeline')?.addEventListener('change', event => {
    if (event.target.id !== 'tl-start' || page.currentDay < 0 || time.parseClock(event.target.value) === null) return;
    const keepFocus = document.activeElement === event.target;
    const plan = readPlan(page.currentDay); plan.start = event.target.value; writePlan(page.currentDay, plan); renderTimeline();
    $('.timeline-settings').open = true;
    if (keepFocus) $('#tl-start').focus({preventScroll:true});
  });

  // ── Today card + location ────────────────────────────────────────────────
  let position = null, locating = false, locationError = '';
  function renderToday() {
    const box = $('#today-card'); if (!box) return;
    const index = page.todayIndex(), today = page.today(), first = page.dayDates[0], last = page.dayDates[page.dayDates.length - 1];
    if (index < 0) {
      if (first && today < first) {
        const days = Math.round((Date.parse(first) - Date.parse(today)) / 86400000);
        const items = store ? store.live('checklist') : [], open = items.filter(item => !item.done).length;
        const checklist = !items.length ? '添加行前清单' : open ? `行前清单还有 ${open} 项` : '行前清单已完成 ✓';
        box.hidden = false;
        box.classList.add('is-countdown');
        box.innerHTML = `<span>还有 ${days} 天出发</span><a href="/kit/?trip=${esc(trip.slug)}#checklist">${checklist}</a>`;
      } else { box.hidden = true; }
      return;
    }
    const day = page.days[index], sun = sunFor(index), plan = readPlan(index);
    const visited = new Set((store ? store.live('visits') : []).map(item => item.id));
    const nextIndex = day.s.findIndex((stop, stopIndex) => !visited.has(stopKey(index, stopIndex)) && !plan.skipped.includes(stopIndex));
    const next = nextIndex >= 0 ? day.s[nextIndex] : null, bed = [...day.s].reverse().find(stop => stop.bed);
    let where = '';
    if (position&&day.s.some(s=>s.ll)) {
      const nearest = day.s.filter(s=>s.ll).map((stop, stopIndex) => ({ stop, stopIndex, km: time.haversineKm(position, stop.ll) })).sort((a, b) => a.km - b.km)[0];
      where = `<p class="today-where">你离「${esc(nearest.stop.n)}」最近，直线约 ${nearest.km < 1 ? Math.round(nearest.km * 1000) + ' 米' : nearest.km.toFixed(nearest.km < 10 ? 1 : 0) + ' 公里'}${next?.ll ? `；到下一站直线约 ${time.haversineKm(position, next.ll).toFixed(0)} 公里` : ''}。直线距离只作方位参考。</p>`;
    }
    box.hidden = false;
    box.classList.remove('is-countdown');
    const open=box.querySelector('.today-details')?.open;
    box.innerHTML = `<details class="today-details" ${open?'open':''}><summary>今天 · 第 ${index + 1} 天${next ? ` · 下一站 ${esc(next.n)}` : ' · 查看今日状况'}</summary><p class="today-eyebrow">今天 · 第 ${index + 1} 天 · ${esc(day.d)}</p><h3>${esc(day.t)}</h3>
      <p class="today-facts">${sun ? `日出 ${time.formatClock(sun.sunrise)} · 日落 ${time.formatClock(sun.sunset)} · ` : ''}${esc(day.km)}${bed ? ` · 今晚住 ${esc(bed.n)}` : ''}</p>
      ${next ? `<div class="today-next"><span>下一站</span><b>${esc(next.n)}</b><small>${next.drive ? `${legWord}约 ${time.formatDuration(next.drive)}` : ''}${next.stay ? ` · 计划停留 ${time.formatDuration(next.stay)}` : ''}</small></div>` : `<p class="today-done">${day.s.length?'今天的站都标记去过了。':'今天还没有安排，点击下方编辑安排添加地点。'}</p>`}
      ${where}${locationError ? `<p class="today-where">${esc(locationError)}</p>` : ''}
      <div class="stop-tool-row today-actions">${next ? mapLinks(next) + `<button type="button" data-today-open="${nextIndex}">看这一站</button>` : ''}${'geolocation' in navigator ? `<button type="button" data-locate ${locating ? 'disabled' : ''}>${locating ? '定位中…' : position ? '重新定位' : '定位我'}</button>` : ''}${page.currentDay !== index ? '<button type="button" data-today-day>打开今天的行程</button>' : ''}</div></details>`;
  }
  $('#today-card')?.addEventListener('click', event => {
    const target = event.target.closest('button'); if (!target) return;
    const index = page.todayIndex();
    if (target.hasAttribute('data-today-day') && index >= 0) page.showDay(index);
    else if (target.dataset.todayOpen !== undefined && index >= 0) { if (page.currentDay !== index) page.showDay(index); document.querySelector(`.stop[data-day="${index}"][data-stop="${target.dataset.todayOpen}"]`)?.scrollIntoView({ block: 'center' }); }
    else if (target.hasAttribute('data-locate')) {
      // Asked for explicitly, used on this device only, never sent anywhere.
      locating = true; locationError = ''; renderToday();
      navigator.geolocation.getCurrentPosition(result => { locating = false; position = [result.coords.latitude, result.coords.longitude]; renderToday(); },
        error => { locating = false; locationError = error.code === 1 ? '没有获得定位权限，可在浏览器设置里允许后重试。' : '暂时定位不到，到开阔处再试一次。'; renderToday(); },
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 120000 });
    }
  });

  // Compose existing data modules; public links remain route-specific.
  function conditionHeading() {
    const index=page.currentDay>=0?page.currentDay:Math.max(0,page.todayIndex());
    const heading=$('#condition-heading');
    if(heading)heading.textContent=index===page.todayIndex()?'今日状况':'出行参考';
    const date=$('#condition-date');
    if(date)date.textContent=`${page.days[index].d.split(' ')[0]} · 第 ${index+1} 天`;
  }
  const links=$('#condition-links');
  const linkLabels={'道路状况':'路况','SafeTravel':'出行安全'};
  if(links)links.innerHTML=(trip.liveLinks||[]).filter(link=>!link.url.includes('/aurora')).map(link=>`<a class="condition-link" href="${esc(link.url)}" target="_blank" rel="noreferrer">${esc(linkLabels[link.label]||link.label)}<span aria-hidden="true">↗</span></a>`).join('');
  const weatherExternal=$('#weather-external'), weatherLink=(trip.liveLinks||[]).find(link=>/天气|气象/.test(link.label));
  if(weatherExternal&&weatherLink)weatherExternal.href=weatherLink.url;
  conditionHeading();document.addEventListener('travel:selection',conditionHeading);

  // ── Aurora outlook ───────────────────────────────────────────────────────
  const aurora = $('#trip-aurora');
  if (aurora && trip.aurora) {
    aurora.hidden = false;
    const status = $('#aurora-status'), content = $('#aurora-content'), cacheKey = key => `travel-aurora:${trip.slug}:${key}`;
    const target = () => {
      const base = page.currentDay >= 0 ? page.currentDay : Math.max(0, page.todayIndex());
      const day = page.days[base], stopIndex = day.s.map(stop => Boolean(stop.bed)).lastIndexOf(true);
      return { dayIndex: base, stopIndex: stopIndex >= 0 ? stopIndex : day.s.length - 1 };
    };
    function draw(data, place) {
      const tonight = page.dayDates[place.dayIndex];
      content.innerHTML = `<p class="weather-location">${esc(page.days[place.dayIndex].s[place.stopIndex].n)}</p>${data.kpAvailable ? '' : '<p class="weather-warning">Kp 预报暂时取不到，以下只按云量判断。</p>'}<ul class="aurora-nights">${data.nights.map(night => {
        const verdict = time.auroraVerdict(night);
        return `<li class="aurora-${verdict.level}${night.date === tonight ? ' is-tonight' : ''}"><span>${esc(night.date.slice(5).replace('-', '/'))}${night.date === tonight ? ' 住这里当晚' : ''}</span><b>${verdict.text}</b><small>平均云量 ${night.cloud ?? '—'}%（低 ${night.low ?? '—'} · 中 ${night.mid ?? '—'} · 高 ${night.high ?? '—'}）· Kp 最高 ${night.kp ?? '—'}${night.clearest ? ` · 最晴 ${esc(night.clearest.time)}（${night.clearest.cloud}%）` : ''}</small></li>`;
      }).join('')}</ul>`;
      const hit = data.nights.find(night => night.date === tonight);
      const dates=data.nights.map(night=>night.date).sort();
      const unavailable=dates.length&&tonight>dates.at(-1)?'极光预报尚未开放':dates.length&&tonight<dates[0]?'该日期已不在预报范围':'当晚暂无预报';
      const stale=data.stale||Date.now()-Date.parse(data.fetchedAt)>30*60000;
      $('#aurora-headline').textContent = hit ? `${stale?'上次参考 · ':''}${time.auroraVerdict(hit).text}` : unavailable;
    }
    let requestVersion=0;
    async function load() {
      const run=++requestVersion;
      const place = target(), key = `${place.dayIndex}:${place.stopIndex}${window.TravelRoutes?.state(trip.slug)?.revision?':r'+window.TravelRoutes.state(trip.slug).revision:''}`;
      if(!page.days[place.dayIndex].s[place.stopIndex].ll){content.replaceChildren();$('#aurora-headline').textContent='确认住宿位置后可查看';status.textContent='';return;}
      let saved = null; try { saved = JSON.parse(localStorage.getItem(cacheKey(key)) || 'null'); } catch {}
      const fresh = saved && Date.now() - Date.parse(saved.fetchedAt) < 12 * 3600000;
      if (fresh) draw(saved, place); else {content.replaceChildren();$('#aurora-headline').textContent='正在查看预报…';}
      if (navigator.onLine === false) { if(fresh)draw({...saved,stale:true},place);else $('#aurora-headline').textContent='联网后可查看预报';status.textContent = fresh ? '当前离线，显示上次获取的参考。' : '当前离线，联网后可查看。'; return; }
      if (fresh && Date.now() - Date.parse(saved.fetchedAt) < 30 * 60000) { status.textContent = ''; return; }
      status.textContent = '正在获取云量与 Kp…';
      try {
        const response = await fetch(`/api/aurora?${new URLSearchParams({ trip: trip.slug, day: String(place.dayIndex), stop: String(place.stopIndex),revision:String(window.TravelRoutes?.state(trip.slug)?.revision||0) })}`, { credentials:'same-origin',cache:'no-store', signal: AbortSignal.timeout(12000) });
        const data = await response.json();
        if(run!==requestVersion||!aurora.isConnected)return;
        if (!response.ok || !Array.isArray(data.nights)) throw new Error(data.error || 'unavailable');
        try { localStorage.setItem(cacheKey(key), JSON.stringify(data)); } catch {}
        draw(data, place); status.textContent = data.stale ? '暂时取不到新数据，显示上次结果。' : '';
      } catch { if(run!==requestVersion||!aurora.isConnected)return;if(fresh)draw({...saved,stale:true},place);else $('#aurora-headline').textContent='暂时无法获取预报';status.textContent = fresh ? '更新未完成，显示上次获取的参考。' : '极光参考暂时无法获取，行程不受影响。'; }
    }
    aurora.addEventListener('toggle', () => { if (aurora.open) load(); });
    document.addEventListener('travel:selection', load);
    load();
  }

  // ── Offline box: compact once saved; iOS keeps site data longer for Home Screen apps ─
  const saveButton = $('#save-offline'), hint = $('#install-hint');
  if (hint) {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    if (ios && !standalone) { hint.hidden = false; hint.textContent = 'iPhone / iPad：Safari 可能清掉一周没打开的网站数据。点底部「分享」→「添加到主屏幕」，并在出发前一晚再点一次「更新离线行程」。'; }
  }

  // ── Wiring ───────────────────────────────────────────────────────────────
  const renderAll = () => { renderTools(); renderTimeline(); renderToday(); };
  let renderedDay=page.currentDay;
  document.addEventListener('travel:selection', () => {
    if(renderedDay===page.currentDay)return;
    renderedDay=page.currentDay;renderTimeline();renderToday();
  });
  window.addEventListener('travel-kit-change', () => { renderTools(); renderToday(); });
  renderAll();
  if (store) store.init({ slug: trip.slug }).catch(() => {});
})();

}; if(window.travelRouteReady)window.travelRouteReady.then(start);else start(); })();
