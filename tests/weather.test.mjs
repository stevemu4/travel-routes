import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {makeWeatherApi,normalizeWeather} from '../server/weather-api.mjs';

function raw(start='2026-09-16'){
  const time=Array.from({length:16},(_,i)=>new Date(Date.parse(start+'T00:00:00Z')+i*86400000).toISOString().slice(0,10));
  return {timezone:'Atlantic/Reykjavik',current_units:{temperature_2m:'°C',wind_speed_10m:'m/s'},daily_units:{wind_gusts_10m_max:'m/s'},current:{time:start+'T12:00',temperature_2m:11,apparent_temperature:8,weather_code:3,wind_speed_10m:5,wind_gusts_10m:10},daily:{time,weather_code:time.map(()=>61),temperature_2m_min:time.map(()=>6),temperature_2m_max:time.map(()=>12),precipitation_probability_max:time.map(()=>70),wind_gusts_10m_max:time.map(()=>15),sunrise:time.map(d=>d+'T07:00'),sunset:time.map(d=>d+'T19:00')}};
}
const request=(query='trip=iceland&day=0&stop=0',method='GET')=>new Request('https://travel.test/api/weather?'+query,{method});
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));

test('weather endpoint accepts only known public itinerary locations and GET without forwarding cookies',async()=>{
  let calls=0,upstream,options;
  const api=makeWeatherApi({fetchImpl:async(url,opts)=>{calls++;upstream=url;options=opts;return Response.json(raw());}});
  for(const query of ['trip=other&day=0&stop=0','trip=iceland&day=-1&stop=0','trip=iceland&day=0&stop=999','trip=iceland&day=&stop=0'])assert.notEqual((await api(request(query))).status,200);
  assert.equal((await api(request(undefined,'POST'))).status,405);assert.equal(calls,0);
  const response=await api(request());assert.equal(response.status,200);assert.equal(calls,1);
  assert.equal(upstream.origin,'https://api.open-meteo.com');assert.equal(upstream.searchParams.get('wind_speed_unit'),'ms');assert.equal(upstream.searchParams.get('forecast_days'),'16');
  assert.equal(options.headers.Cookie,undefined);assert.match(response.headers.get('cache-control'),/public/);
});

test('weather caches for 30 minutes and coalesces concurrent requests',async()=>{
  let now=Date.parse('2026-09-16T12:00Z'),calls=0,resolve;
  const api=makeWeatherApi({now:()=>now,fetchImpl:()=>{calls++;return new Promise(r=>{resolve=r;});}});
  const a=api(request()),b=api(request());await tick();assert.equal(calls,1);resolve(Response.json(raw()));
  assert.equal((await a).status,200);assert.equal((await b).status,200);await api(request());assert.equal(calls,1);
  now+=31*60000;const next=api(request());await tick();assert.equal(calls,2);resolve(Response.json(raw()));await next;
});

test('provider failure serves explicitly stale data for at most a day and is never silently cached',async()=>{
  let now=Date.parse('2026-09-16T12:00Z'),broken=false;
  const api=makeWeatherApi({now:()=>now,fetchImpl:async()=>{if(broken)throw new Error('network');return Response.json(raw());}});
  await api(request());broken=true;now+=31*60000;
  const stale=await api(request());assert.equal((await stale.json()).stale,true);assert.equal(stale.headers.get('cache-control'),'no-store');
  now+=24*3600000;assert.equal((await api(request())).status,503);
});

test('invalid provider payload, wrong units, HTTP errors and aborted requests produce 503',async()=>{
  for(const fetchImpl of [async()=>Response.json({}),async()=>new Response('',{status:429}),async()=>{throw new DOMException('Timeout','AbortError');},async()=>{const r=raw();r.daily_units.wind_gusts_10m_max='km/h';return Response.json(r);}]){
    const response=await makeWeatherApi({fetchImpl})(request());assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store');
  }
  const r=raw();r.current.temperature_2m=null;r.daily.precipitation_probability_max[0]=null;
  const data=normalizeWeather(r,new Date().toISOString());assert.equal(data.current.temperature_2m,null);assert.equal(data.daily[0].precipitation_probability_max,null);
});

async function ui(fetcher=async()=>Response.json({...normalizeWeather(raw(),new Date().toISOString()),stale:false}),{offline=false,storage=[]}={}){
  const html=await readFile(new URL('../dist/iceland/index.html',import.meta.url),'utf8');
  const dom=new JSDOM(html,{url:'https://travel.test/iceland/',runScripts:'outside-only'}),w=dom.window;
  w.TRIP=JSON.parse(html.match(/window.TRIP = (.*);<\/script>/)[1]);
  Object.defineProperty(w.navigator,'onLine',{value:!offline});
  for(const [key,value] of storage)w.localStorage.setItem(key,value);
  const calls=[];w.fetch=(...args)=>{calls.push(args);return fetcher(...args);};
  w.eval(await readFile(new URL('../assets/weather.js',import.meta.url),'utf8'));
  const $=selector=>w.document.querySelector(selector);
  const open=async()=>{$('#trip-weather').open=true;await tick();};
  return {dom,w,$,calls,open};
}

test('weather loads on expansion, separates current from out-of-range trip dates and has attribution',async()=>{
  const s=await ui();assert.equal(s.calls.length,0);assert.equal(s.$('select').options.length,31);
  await s.open();assert.equal(s.calls.length,1);assert.match(s.$('.weather-now').textContent,/当前天气.*09\/16/);
  assert.match(s.$('.weather-visit').textContent,/10\/02.*尚未进入预报范围/);assert.match(s.$('.weather-visit').textContent,/09\/16–10\/01/);
  assert.equal(s.$('.weather-forecast tbody').children.length,16);assert.match(s.$('.weather-source').textContent,/Open-Meteo.*CC BY 4.0/);
  assert.match(s.$('#weather-brief').textContent,/当前天气 · 09\/16 12:00/);assert.match(s.$('#weather-brief').textContent,/11°C/);assert.doesNotMatch(s.$('#weather-brief').textContent,/10\/02/);
  assert.equal(s.calls[0][1].credentials,'same-origin');assert.equal(s.calls[0][1].cache,'no-store');s.dom.window.close();
});

test('matching forecast uses the actual visit date; missing values stay missing',async()=>{
  const r=raw('2026-10-01');r.current.temperature_2m=null;r.daily.temperature_2m_max[1]=19;r.daily.precipitation_probability_max[1]=null;
  const s=await ui(async()=>Response.json({...normalizeWeather(r,new Date().toISOString()),stale:false}));await s.open();
  assert.match(s.$('.weather-visit').textContent,/10\/02.*到访当天预报/);assert.match(s.$('.weather-visit').textContent,/19°C/);assert.match(s.$('.weather-visit').textContent,/降水概率 —/);assert.match(s.$('.weather-now strong').textContent,/—/);
  s.dom.window.close();
});

test('late responses cannot overwrite a newly selected place; repeated visits use the correct date',async()=>{
  const resolvers=[];const s=await ui(()=>new Promise(resolve=>resolvers.push(resolve)));await s.open();
  s.$('select').value='1:0';s.$('select').dispatchEvent(new s.w.Event('change'));assert.equal(resolvers.length,2);
  resolvers[1](Response.json({...normalizeWeather(raw(),new Date().toISOString()),stale:false}));await tick();
  const chosen=s.$('.weather-location').textContent;resolvers[0](Response.json({...normalizeWeather(raw(),new Date().toISOString()),stale:false}));await tick();
  assert.equal(s.$('.weather-location').textContent,chosen);assert.match(s.$('.weather-visit').textContent,/10\/03/);
  s.w.document.dispatchEvent(new s.w.CustomEvent('travel:selection',{detail:{dayIndex:3,stopIndex:0}}));assert.equal(s.$('select').value,'3:0');s.dom.window.close();
});

test('errors offer manual refresh and do not alter the itinerary or display made-up weather',async()=>{
  let failed=true;const s=await ui(async()=>{if(failed)throw new Error('offline');return Response.json({...normalizeWeather(raw(),new Date().toISOString()),stale:false});});
  await s.open();assert.match(s.$('#weather-status').textContent,/暂时无法更新/);assert.equal(s.$('#weather-content').textContent,'');assert.equal(s.$('#weather-refresh').disabled,false);assert.ok(s.$('#daylist'));
  failed=false;s.$('#weather-refresh').click();await tick();assert.equal(s.$('#weather-status').textContent,'');assert.ok(s.$('.weather-now'));s.dom.window.close();
});

test('offline reload shows explicitly old weather without a network request; expired data is discarded',async()=>{
  const first=await ui();await first.open();const storage=Object.entries(first.w.localStorage);assert.equal(storage.length,1);first.dom.window.close();
  const offline=await ui(undefined,{offline:true,storage});await offline.open();assert.equal(offline.calls.length,0);assert.match(offline.$('#weather-status').textContent,/当前离线.*不是实时/);assert.match(offline.$('.weather-now').textContent,/上次天气/);assert.match(offline.$('#weather-brief').textContent,/上次天气/);offline.dom.window.close();
  const data=JSON.parse(storage[0][1]);data.fetchedAt=new Date(Date.now()-25*3600000).toISOString();
  for(const value of [JSON.stringify(data),'not-json']){
    const old=await ui(undefined,{offline:true,storage:[[storage[0][0],value]]});await old.open();assert.equal(old.calls.length,0);assert.equal(old.$('#weather-content').textContent,'');old.dom.window.close();
  }
});

test('closing an in-flight forecast clears the busy summary and selecting a stop uses that stop',async()=>{
 const pending=[];const s=await ui(()=>new Promise(resolve=>pending.push(resolve)));
 try{
  await s.open();s.$('#trip-weather').open=false;await tick();
  assert.equal(s.calls[0][1].signal.aborted,true);assert.match(s.$('#weather-brief').textContent,/展开查看/);
  assert.equal(s.$('#weather-status').textContent,'');assert.equal(s.$('#weather-refresh').disabled,false);
  pending[0](Response.json({...normalizeWeather(raw(),new Date().toISOString()),stale:false}));await tick();
  assert.equal(s.$('.weather-now'),null);
  s.w.travelTrip={selectedStop:{dayIndex:1,stopIndex:0}};
  s.w.document.dispatchEvent(new s.w.CustomEvent('travel:selection',{detail:{dayIndex:1,stopIndex:0}}));
  assert.equal(s.$('#weather-location').value,'1:0');assert.match(s.calls[1][0],/day=1&stop=0/);
 }finally{s.dom.window.close();}
});
