import {authorizedRoutes} from './authorized-routes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const root = new URL('../', import.meta.url);
async function setup(hash = '', { mobile = false, withMap = true, slug = 'iceland', mutate } = {}) {
  const html = await readFile(new URL(`dist/${slug}/index.html`, root), 'utf8');
  const dom = new JSDOM(html, { url: `https://travel.test/${slug}/?today=2026-09-20${hash}`, runScripts: 'outside-only' });
  const { window: w } = dom;
  Object.defineProperty(w, 'scrollY', { value: 0, writable: true });
  w.scrollTo = ({top}) => { w.scrollY = top; };
  w.matchMedia = () => ({ matches: mobile, addEventListener() {} });
  w.HTMLElement.prototype.scrollIntoView = function () {};
  const active = new Set();
  const state = { active, center: null, bounds: null, popup: null };
  if (withMap) {
    const map = { setView(ll) { state.center = ll; return this; }, removeLayer(layer) { active.delete(layer); }, fitBounds(bounds) { state.bounds = bounds; }, invalidateSize() {} };
    const addTo = function(target) { if (target === map) active.add(this); else target.addLayer(this); return this; };
    w.L = {
      map: () => map,
      tileLayer: () => ({ addTo() {} }),
      latLngBounds: value => value,
      layerGroup: () => ({ items: new Set(), addTo, addLayer(item) { this.items.add(item); return this; }, clearLayers() { this.items.clear(); return this; } }),
      polyline: (points,options) => ({ kind: 'line', points, options, addTo }),
      circleMarker: ll => ({ kind: 'marker', ll, addTo, bindPopup(text) { this.popup = text; return this; }, on(type, fn) { this[type] = fn; return this; }, getLatLng() { return ll; }, openPopup() { state.popup = this.popup; } }),
    };
  }
  state.basemapStarts = 0;
  w.attachTravelBasemap = () => { state.basemapStarts += 1; };
  w.TRIP = JSON.parse(html.match(/window.TRIP = (.*);<\/script>/)[1]);
  if(mutate)mutate(w.TRIP);
  w.eval(await readFile(new URL('assets/trip.js', root), 'utf8'));
  const $ = selector => w.document.querySelector(selector);
  const $$ = selector => [...w.document.querySelectorAll(selector)];
  const markers = () => [...active].flatMap(group => [...group.items]).filter(item => item.kind === 'marker');
  return { dom, w, $, $$, state, markers };
}

test('date navigation supports arrow keys, Home and End while preserving selected-day state', async () => {
  const {dom,w,$,$$}=await setup('#day=1&view=list',{mobile:true});
  const press=(button,key)=>button.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  press($$('.daychip')[0],'End');
  assert.equal($$('.daychip')[6].getAttribute('aria-pressed'),'true');
  assert.equal(w.document.activeElement,$$('.daychip')[6]);
  assert.match(w.location.hash,/day=7/);
  press($$('.daychip')[6],'ArrowLeft');
  assert.equal($$('.daychip')[5].getAttribute('aria-pressed'),'true');
  press($$('.daychip')[5],'Home');
  assert.equal($('#overviewchip').getAttribute('aria-pressed'),'true');
  assert.equal(w.document.activeElement,$('#overviewchip'));
  press($('#overviewchip'),'ArrowRight');
  assert.equal($$('.daychip')[0].getAttribute('aria-pressed'),'true');
  assert.equal($$('.daychip').filter(b=>b.getAttribute('aria-pressed')==='true').length,1);
  dom.window.close();
});

test('mobile list does not request hidden map tiles; opening the map starts the basemap only once', async () => {
  const {dom,$,state} = await setup('', {mobile:true});
  assert.equal(state.basemapStarts,0);
  $('.view-button[data-view="map"]').click(); assert.equal(state.basemapStarts,1);
  $('.view-button[data-view="list"]').click(); $('.view-button[data-view="map"]').click();
  assert.equal(state.basemapStarts,1); dom.window.close();
});

test('the route opens on daily arrangements with one optional place lookup and no repeated destination intro', async () => {
  const { dom, w, $, $$, markers } = await setup('', { mobile: true });
  assert.equal(w.document.body.dataset.mobileView, 'list');
  assert.equal($('#place-browser').open, false);
  assert.equal($('.browse-tabs'), null);
  assert.equal($('.trip-intro'), null);
  assert.equal($('#allbtn'), null);
  assert.equal($$('.dayrow').length, 7);
  assert.equal($('#unique-place-total').textContent, '29 个地点');
  assert.equal(markers().length, 2, 'before departure the first day is selected');
  $('#overviewchip').click();
  assert.equal(markers().length, 31, 'the complete itinerary remains available');
  dom.window.close();
});

test('floating map control toggles the view and preserves the selected day', async () => {
  const {dom,w,$,state}=await setup('#day=3', {mobile:true});
  $('#view-toggle').click();
  assert.equal(w.document.body.dataset.mobileView,'map');
  assert.equal(state.basemapStarts,1);
  assert.equal($('#view-toggle').getAttribute('aria-label'),'返回行程列表');
  $('#view-toggle').click();
  assert.equal(w.document.body.dataset.mobileView,'list');
  assert.equal(w.travelTrip.currentDay,2);
  assert.equal($('#view-toggle').getAttribute('aria-label'),'打开地图');
  dom.window.close();
});

test('locating a waterfall preserves the day, all seven results, card identity, scroll position and selected stop across closing lookup', async () => {
  const { dom, w, $, $$, state } = await setup('#day=1&panel=places&category=waterfall');
  assert.equal($$('.place-card').length, 7);
  const card = $$('.place-card').find(card => card.textContent.includes('斯科加瀑布'));
  const locate = card.querySelector('[data-locate-place]');
  $('#side').scrollTop = 440;
  locate.click();
  assert.equal($$('.place-card').length, 7);
  assert.equal($$('.daychip')[0].getAttribute('aria-pressed'), 'true');
  assert.equal($('.place-card.is-selected'), card);
  assert.equal($('#side').scrollTop, 440);
  assert.deepEqual([...state.center], [63.532, -19.5113]);
  assert.match(state.popup, /斯科加瀑布/);
  const params = new URLSearchParams(w.location.hash.slice(1));
  assert.equal(params.get('day'), '1'); assert.equal(params.get('focusDay'), '3');
  assert.equal(params.get('stop'), '3'); assert.equal(params.get('category'), 'waterfall');
  $('#place-browser > summary').click();
  assert.equal($('#itinerary-panel').hidden, false);
  assert.equal($('.stop.is-selected').dataset.day, '2');
  assert.equal($('#selection-context').hidden, false);
  assert.match($('#map-selection').textContent, /斯科加瀑布/);
  $('#place-browser > summary').click();
  assert.equal($('.place-card.is-selected'), card);
  assert.equal($('#side').scrollTop, 440);
  assert.equal($('[data-category="waterfall"]').getAttribute('aria-pressed'), 'true');
  dom.window.close();
});

test('place cards merge repeat visits while preserving dates and original per-visit notes', async () => {
  const { dom, $, $$, markers } = await setup('#panel=places');
  assert.equal($$('.place-card').length, 29);
  assert.equal(markers().length, 29);
  const hotel = $$('.place-card').filter(card => card.querySelector('h3').textContent === 'Midgardur by Center Hotels');
  assert.equal(hotel.length, 1);
  assert.match(hotel[0].textContent, /第 1 天、第 7 天/);
  assert.match(hotel[0].textContent, /Icelandic Street Food/);
  assert.match(hotel[0].textContent, /还车前加满油/);
  const lagoon = $$('.place-card').filter(card => card.querySelector('h3').textContent === '杰古沙龙冰河湖');
  assert.equal(lagoon.length, 1);
  assert.match(lagoon[0].textContent, /第 4 天、第 5 天/);
  assert.match(lagoon[0].textContent, /昨天天气不好的话/);
  assert.equal($$('.place-card h3').some(h => h.textContent === '冰河湖二刷'), false);
  $('[data-category="stay"]').click(); assert.equal($$('.place-card').length, 6);
  $('[data-category="glacier"]').click(); assert.equal($$('.place-card').length, 4);
  dom.window.close();
});

test('only an explicit day action changes the itinerary date, and returning to lookup retains the category', async () => {
  const { dom, w, $, $$ } = await setup('#day=1&panel=places&category=glacier');
  const card = $$('.place-card').find(card => card.querySelector('h3').textContent === '杰古沙龙冰河湖');
  card.querySelector('[data-visit-day="4"]').click();
  assert.equal($('#place-browser').open, false);
  assert.equal($$('.daychip')[4].getAttribute('aria-pressed'), 'true');
  assert.equal($$('.dayrow').filter(row => !row.hidden).length, 1);
  assert.match($('.stop.is-selected').textContent, /冰河湖二刷/);
  assert.equal(w.document.body.dataset.mobileView, 'list');
  $('#place-browser > summary').click();
  assert.equal($('[data-category="glacier"]').getAttribute('aria-pressed'), 'true');
  assert.equal($$('.place-card').length, 4);
  assert.equal($('.place-card.is-selected'), card);
  dom.window.close();
});

test('mobile locating returns to the same list position and focused card without changing the day or category', async () => {
  const { dom, w, $, $$ } = await setup('#panel=places&category=waterfall', { mobile: true });
  const card = $$('.place-card').find(card => card.textContent.includes('斯科加瀑布'));
  const button = card.querySelector('[data-locate-place]');
  w.scrollTo({ top: 930 }); button.focus(); button.click();
  assert.equal(w.document.body.dataset.mobileView, 'map');
  assert.equal(w.scrollY, 0);
  assert.equal($('#overviewchip').getAttribute('aria-pressed'), 'true');
  $('.view-button[data-view="list"]').click();
  assert.equal(w.document.body.dataset.mobileView, 'list');
  assert.equal(w.scrollY, 930);
  assert.equal(w.document.activeElement, button);
  assert.equal($('.place-card.is-selected'), card);
  assert.equal($$('.place-card').length, 7);
  dom.window.close();
});

test('shared URLs independently restore the itinerary date, located stop and category', async () => {
  const first = await setup('#day=1&panel=places&category=waterfall');
  first.$$('.place-card').find(card => card.textContent.includes('斯科加瀑布')).querySelector('[data-locate-place]').click();
  const second = await setup(first.w.location.hash, { mobile: true });
  assert.equal(second.$$('.daychip')[0].getAttribute('aria-pressed'), 'true');
  assert.equal(second.$$('.place-card').length, 7);
  assert.match(second.$('.place-card.is-selected').textContent, /斯科加瀑布/);
  assert.deepEqual([...second.state.center], [63.532, -19.5113]);
  second.w.history.replaceState(null, '', '#day=3&stop=3&view=list');
  second.w.dispatchEvent(new second.w.HashChangeEvent('hashchange'));
  assert.equal(second.$('#place-browser').open, false);
  assert.equal(second.w.document.body.dataset.mobileView, 'list');
  assert.match(second.$('.stop.is-selected').textContent, /斯科加/);
  first.dom.window.close(); second.dom.window.close();
});

test('without the map library, notes and explicit day links remain usable without fake map actions', async () => {
  const { dom, w, $, $$ } = await setup('#panel=places&category=food', { mobile: true, withMap: false });
  assert.equal(w.document.body.dataset.mobileView, 'list');
  assert.equal($$('.place-card').length, 1);
  assert.equal($('[data-locate-place]'), null);
  $('[data-visit-day]').click();
  assert.equal($('#itinerary-panel').hidden, false);
  assert.match($('.stop.is-selected').textContent, /龙虾午餐/);
  dom.window.close();
});

test('invalid URL state falls back to the full itinerary and valid categories', async () => {
  const { dom, $, $$, markers } = await setup('#day=999&focusDay=999&stop=999&panel=places&category=unknown');
  assert.equal($$('.place-card').length, 29);
  assert.equal(markers().length, 29);
  assert.equal($('[data-category="all"]').getAttribute('aria-pressed'), 'true');
  assert.equal($('.place-card.is-selected'), null);
  dom.window.close();
});

test('journey index excludes destination highlights while the Iceland place browser preserves scenery and itinerary details', async () => {
  const original = JSON.parse(await readFile(new URL('data/trips/iceland.json', root), 'utf8'));
  const { dom, w } = await setup();
  for (const [di, day] of original.days.entries()) {
    for (const [si, stop] of day.s.entries()) {
      const actual = w.TRIP.days[di].s[si];
      assert.equal(actual.n, stop.n); assert.equal(actual.x, stop.x);
      assert.deepEqual([...actual.ll], stop.ll);
      assert.equal(Boolean(actual.bed), Boolean(stop.bed));
      assert.ok(actual.category); assert.ok(actual.placeId);
    }
  }
  const home = new JSDOM(await readFile(new URL('dist/index.html', root), 'utf8'),{url:'https://travel.test/',runScripts:'outside-only'});
  home.window.TravelCatalog={href:t=>'/'+t.slug+'/'};home.window.travelCatalogReady=Promise.resolve({revision:0,routes:authorizedRoutes()});home.window.eval(await readFile(new URL('assets/route-catalog.js',root),'utf8'));await new Promise(r=>setTimeout(r,0));
  assert.match(home.window.document.querySelector('.destination-copy h2').textContent, /冰岛七天自驾路线/);
  assert.doesNotMatch(home.window.document.body.textContent, /选一处目的地|放进旅程|个目的地/);
  assert.equal(home.window.document.querySelector('.highlights'), null);
  assert.equal(home.window.document.querySelectorAll('.destination-card').length, 4);
  const links = [...home.window.document.querySelectorAll('.destination-actions a[href$="#panel=places"]')];
  assert.deepEqual(links.map(link => link.getAttribute('href')), ['/iceland/#panel=places', '/brussels/#panel=places', '/paris/#panel=places', '/faroe/#panel=places']);
  assert.doesNotMatch(home.window.document.body.textContent, /斯科加瀑布|杰古沙龙冰河湖|这段路线里的风景/);
  w.document.querySelector('#place-browser > summary').click();
  for (const name of ['斯科加瀑布 Skógafoss', '杰古沙龙冰河湖', 'Vestrahorn 蝙蝠山 / Stokksnes']) {
    const card = [...w.document.querySelectorAll('.place-card')].find(card => card.textContent.includes(name));
    assert.ok(card, `Iceland scenery is still accessible: ${name}`);
    const stop = w.TRIP.days.flatMap(day => day.s).find(stop => stop.n === name);
    assert.equal(card.querySelector('img').getAttribute('src'), stop.image);
    assert.ok(card.querySelector('[data-visit-day]'));
  }
  dom.window.close(); home.window.close();
});


test('Faroe overview fits its island routes and offers Copenhagen and the full journey',async()=>{
 const {dom,w,$,state}=await setup('#all=1',{slug:'faroe'});
 try{
  assert.equal(w.travelTrip.currentDay,-1);assert(state.bounds.length>15);assert(state.bounds.every(p=>p[0]>61&&p[1]<0));
  assert.equal($('[data-map-region="faroe"]').getAttribute('aria-pressed'),'true');
  const lines=()=>[...state.active].flatMap(g=>[...g.items]).filter(i=>i.kind==='line');
  assert(lines().length>=6,'known local routes remain connected despite unbooked hotels');
  assert(lines().some(l=>l.options.dashArray&&l.points[0][0]>61&&l.points[1][0]<56),'inter-region transport has a distinct dashed line');
  $('[data-map-region="copenhagen"]').click();assert(state.bounds.every(p=>p[0]<56&&p[1]>12));assert.match(w.location.hash,/region=copenhagen/);
  $('[data-map-region="all"]').click();assert(state.bounds.some(p=>p[0]>61));assert(state.bounds.some(p=>p[0]<56));
  w.travelTrip.showDay(4);assert(state.bounds.every(p=>p[0]>61));assert.equal($('[data-map-region="faroe"]').getAttribute('aria-pressed'),'true');
  w.travelTrip.showDay(6);assert(state.bounds.every(p=>p[0]<56),'flight day fits the destination city rather than the ocean');
  w.travelTrip.showAll();assert(state.bounds.every(p=>p[0]>61));
 }finally{dom.window.close();}
});
test('unknown coordinates break only their route gap, with no invented bridge',async()=>{
 const {dom,state}=await setup('#day=1',{mutate:t=>{t.days[0].s=[{n:'A',ll:[64,-20]},{n:'B',ll:[64,-19]},{n:'Unknown',ll:null},{n:'C',ll:[65,-18]},{n:'D',ll:[65,-17]},{n:'Stay pending',ll:null}].map((s,i)=>({...s,id:'stop-gap-'+i,x:''}));}});
 try{const lines=[...state.active].flatMap(g=>[...g.items]).filter(i=>i.kind==='line');assert.equal(lines.length,2);assert.deepEqual(JSON.parse(JSON.stringify(lines.map(l=>l.points))),[[[64,-20],[64,-19]],[[65,-18],[65,-17]]]);}finally{dom.window.close();}
});
test('unqualified Faroe links start on the main destination and shared regional views survive reload',async()=>{
 for(const [hash,lat] of [['',62],['#all=1&region=copenhagen',55]]){
  const {dom,w,state}=await setup(hash,{slug:'faroe',mobile:true});try{assert.equal(w.travelTrip.currentDay,-1);assert(state.bounds.every(p=>lat===62?p[0]>61&&p[0]<63:p[0]>55&&p[0]<56));w.travelTrip.showStop(4,3);assert.deepEqual([...state.center],[62.3702,-6.8116]);}finally{dom.window.close();}
 }
});

test('day headings collapse in place, unused categories are absent and unlocated stops stay in the list',async()=>{
 const {dom,w,$,$$}=await setup('#all=1',{mobile:true,mutate:trip=>{
  trip.destination.categories.push({id:'missing',label:'无安排'});
  trip.days[0].s[0].ll=null;
 }});
 try{
  assert.equal($('[data-category="missing"]'),null);
  assert.equal($$('.place-card').length,0);
  const head=$('.dayhead');head.click();assert.equal(head.getAttribute('aria-expanded'),'true');
  $('.stop').click();assert.equal(w.document.body.dataset.mobileView,'list');
  head.click();assert.equal(head.getAttribute('aria-expanded'),'false');assert.equal($$('.dayrow:not([hidden])').length,7);
 }finally{w.close();}
});
