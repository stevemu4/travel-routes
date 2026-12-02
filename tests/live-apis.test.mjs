import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {trips,stopAt} from '../server/trips.mjs';
import {makeAuroraApi,normalizeKp,normalizeClouds,nights} from '../server/aurora-api.mjs';
import {makeRatesApi,normalizeRates} from '../server/rates-api.mjs';
import {makeWeatherApi} from '../server/weather-api.mjs';
import core from '../assets/expenses-core.js';

const hours=(from,count)=>Array.from({length:count},(_,i)=>new Date(Date.parse(from+':00Z')+i*3600000).toISOString().slice(0,16));
const cloudReply=(timezone='Atlantic/Reykjavik',offset=0)=>{const time=hours('2026-10-03T00:00',96);const flat=v=>time.map(()=>v);return {timezone,utc_offset_seconds:offset,hourly:{time,cloud_cover:time.map(t=>t.startsWith('2026-10-03')||t.startsWith('2026-10-04T0')?10:90),cloud_cover_low:flat(5),cloud_cover_mid:flat(10),cloud_cover_high:flat(20)}};};
const kpReply=[['time_tag','kp','observed','noaa_scale'],['2026-10-03 21:00:00','4.33','predicted',null],['2026-10-04 00:00:00','2.00','predicted',null],['2026-10-04 21:00:00','1.00','predicted',null]];

test('the server route registry covers every published route',async()=>{
  const site=JSON.parse(await readFile(new URL('../data/site.json',import.meta.url),'utf8'));
  assert.deepEqual(Object.keys(trips).sort(),[...site.routes].sort());
  assert.equal(stopAt(new URLSearchParams('trip=iceland&day=0&stop=1')).stop.n,'Midgardur by Center Hotels');
  assert.equal(stopAt(new URLSearchParams('trip=__proto__&day=0&stop=0')).status,400);
  assert.equal(stopAt(new URLSearchParams('trip=iceland&day=0&stop=99')).status,404);
  assert.equal(stopAt(new URLSearchParams('trip=iceland&day=x&stop=0')).status,400);
});

test('weather now serves every route in that route\'s timezone',async()=>{
  let asked;const daily={time:['2026-10-10'],weather_code:[1],temperature_2m_max:[14],temperature_2m_min:[8],precipitation_probability_max:[20],wind_gusts_10m_max:[9],sunrise:['2026-10-10T07:58'],sunset:['2026-10-10T19:02']};
  const api=makeWeatherApi({fetchImpl:async url=>{asked=new URL(url);return Response.json({timezone:asked.searchParams.get('timezone'),current:{time:'2026-10-10T10:00',temperature_2m:12,apparent_temperature:10,weather_code:1,wind_speed_10m:4,wind_gusts_10m:8},current_units:{temperature_2m:'°C',wind_speed_10m:'m/s'},daily_units:{wind_gusts_10m_max:'m/s'},daily});}});
  const ok=await api(new Request('https://travel.test/api/weather?trip=brussels&day=1&stop=0'));
  assert.equal(ok.status,200);assert.equal(asked.searchParams.get('timezone'),'Europe/Brussels');assert.equal((await ok.json()).timezone,'Europe/Brussels');
  assert.equal((await api(new Request('https://travel.test/api/weather?trip=nowhere&day=0&stop=0'))).status,400);
});

test('aurora outlook groups 21:00–03:00 by evening, tolerates both Kp formats and a Kp outage',async()=>{
  assert.deepEqual(normalizeKp(kpReply).map(r=>r.kp),[4.33,2,1]);
  assert.deepEqual(normalizeKp([{time_tag:'2026-10-03T21:00:00',kp:3}]).map(r=>r.kp),[3]);
  assert.throws(()=>normalizeKp({}));assert.throws(()=>normalizeKp([['time_tag','kp']]));
  const list=nights(normalizeClouds(cloudReply(),'Atlantic/Reykjavik'),normalizeKp(kpReply));
  assert.equal(list[0].date,'2026-10-03');assert.equal(list[0].cloud,10);assert.equal(list[0].kp,4.33);assert.equal(list[1].date,'2026-10-04');assert.equal(list[1].cloud,90);assert.equal(list[1].kp,1);
  assert.throws(()=>normalizeClouds(cloudReply('Europe/Paris'),'Atlantic/Reykjavik'));
  // Local wall-clock hours convert to instants with the provider's UTC offset.
  assert.equal(normalizeClouds(cloudReply('Europe/Brussels',7200),'Europe/Brussels')[0].at,Date.parse('2026-10-02T22:00:00Z'));

  let kpDown=false,calls=0,clock=Date.parse('2026-10-03T12:00:00Z');
  const api=makeAuroraApi({now:()=>clock,fetchImpl:async url=>{calls++;if(String(url).includes('swpc'))return kpDown?new Response('',{status:503}):Response.json(kpReply);return Response.json(cloudReply());}});
  const url='https://travel.test/api/aurora?trip=iceland&day=1&stop=5';
  const first=await(await api(new Request(url))).json();assert.equal(first.kpAvailable,true);assert.equal(first.nights[0].kp,4.33);
  await api(new Request(url));assert.equal(calls,2,'second request is served from cache');
  assert.equal((await api(new Request('https://travel.test/api/aurora?trip=brussels&day=0&stop=0'))).status,404);
  assert.equal((await api(new Request(url,{method:'POST'}))).status,405);
  kpDown=true;clock+=31*60000;
  const cloudOnly=await(await api(new Request('https://travel.test/api/aurora?trip=iceland&day=2&stop=7'))).json();
  assert.equal(cloudOnly.kpAvailable,false);assert.equal(cloudOnly.nights[0].kp,null);assert.equal(cloudOnly.nights[0].cloud,10);
});

test('reference rates are inverted to ledger micros, cached, and fall back to the second source',async()=>{
  const reply={base:'CNY',date:'2026-09-18',rates:{ISK:19.31,EUR:0.1206,USD:0.1405,XXX:1,JPY:0,KRW:'bad'}};
  const normal=normalizeRates(reply);
  assert.deepEqual(Object.keys(normal.rates).sort(),['EUR','ISK','USD']);assert.equal(normal.rates.ISK,Math.round(1000000/19.31));
  // The stored unit must be directly usable by the ledger's own conversion.
  assert.equal(core.converted(10000,'ISK',normal.rates.ISK),Math.round(10000*normal.rates.ISK/10000));
  assert.throws(()=>normalizeRates({...reply,base:'EUR'}));assert.throws(()=>normalizeRates({...reply,rates:{}}));
  const seen=[];let clock=1e12,down=false;
  const api=makeRatesApi({now:()=>clock,fetchImpl:async url=>{seen.push(new URL(url).host);if(down||seen.length===1)return new Response('',{status:502});return Response.json(reply);}});
  const first=await api(new Request('https://travel.test/api/rates'));assert.equal(first.status,200);assert.deepEqual(seen,['api.frankfurter.dev','api.frankfurter.app']);
  assert.equal((await first.json()).rates.EUR,Math.round(1000000/0.1206));
  await api(new Request('https://travel.test/api/rates'));assert.equal(seen.length,2);
  down=true;clock+=7*3600000;const stale=await(await api(new Request('https://travel.test/api/rates'))).json();assert.equal(stale.stale,true);
  clock+=8*86400000;assert.equal((await api(new Request('https://travel.test/api/rates'))).status,503);
});
