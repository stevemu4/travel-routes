import {stopAt} from './trips.mjs';

// Night-sky outlook for a stop: hourly cloud cover (Open-Meteo) plus NOAA's planetary Kp forecast.
// Both upstreams are public and keyless. Aurora forecasts are inherently rough; the client says so.
const TTL = 30 * 60 * 1000, STALE_LIMIT = 12 * 60 * 60 * 1000;
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;

export function normalizeKp(raw) {
  // NOAA has published this product both as [header, ...rows] and as objects; accept either.
  if (!Array.isArray(raw)) throw new Error('Invalid Kp response');
  const rows = Array.isArray(raw[0]) ? raw.slice(1).map(row => ({time: row[0], kp: row[1]})) : raw.map(row => ({time: row.time_tag, kp: row.kp ?? row.kp_index}));
  const result = rows.map(row => ({at: Date.parse(String(row.time).replace(' ', 'T').replace(/Z?$/, 'Z')), kp: Number(row.kp)})).filter(row => Number.isFinite(row.at) && Number.isFinite(row.kp) && row.kp >= 0 && row.kp <= 9);
  if (!result.length) throw new Error('Empty Kp response');
  return result;
}

export function normalizeClouds(raw, timezone) {
  const hourly = raw?.hourly;
  if (raw?.timezone !== timezone || !Array.isArray(hourly?.time) || !hourly.time.length || hourly.time.length > 24 * 8) throw new Error('Invalid cloud response');
  const offset = Number(raw.utc_offset_seconds);
  if (!Number.isFinite(offset)) throw new Error('Missing UTC offset');
  for (const key of ['cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high']) if (!Array.isArray(hourly[key]) || hourly[key].length !== hourly.time.length) throw new Error('Incomplete cloud response');
  return hourly.time.map((local, i) => ({local, at: Date.parse(local + ':00Z') - offset * 1000, cloud: number(hourly.cloud_cover[i]), low: number(hourly.cloud_cover_low[i]), mid: number(hourly.cloud_cover_mid[i]), high: number(hourly.cloud_cover_high[i])}));
}

// A "night" runs 21:00–03:00 local and is labelled by the evening's date.
export function nights(clouds, kp) {
  const groups = new Map();
  for (const hour of clouds) {
    const clock = Number(hour.local.slice(11, 13));
    if (clock < 21 && clock > 2) continue;
    const date = clock >= 21 ? hour.local.slice(0, 10) : new Date(Date.parse(hour.local.slice(0, 10) + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(hour);
  }
  const mean = (list, key) => { const values = list.map(item => item[key]).filter(value => value !== null); return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null; };
  return [...groups.entries()].filter(([, hours]) => hours.length >= 5).map(([date, hours]) => {
    const from = hours[0].at, to = hours.at(-1).at + 3600000;
    const window = kp.filter(row => row.at + 3 * 3600000 > from && row.at < to);
    const best = hours.reduce((a, b) => (b.cloud ?? 101) < (a.cloud ?? 101) ? b : a);
    return {date, cloud: mean(hours, 'cloud'), low: mean(hours, 'low'), mid: mean(hours, 'mid'), high: mean(hours, 'high'),
      clearest: best.cloud === null ? null : {time: best.local.slice(11, 16), cloud: best.cloud}, kp: window.length ? Math.max(...window.map(row => row.kp)) : null};
  });
}

export function makeAuroraApi({fetchImpl = fetch, now = () => Date.now(), resolveStop=async request=>stopAt(new URL(request.url).searchParams)} = {}) {
  const cache = new Map(), pending = new Map();
  const json = (data, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': status === 200 && !data.stale ? 'public, max-age=300' : 'no-store', 'X-Content-Type-Options': 'nosniff'}});
  const get = async url => { const response = await fetchImpl(url, {signal: AbortSignal.timeout(8000), headers: {Accept: 'application/json'}}); if (!response.ok) throw new Error('Upstream unavailable'); return response.json(); };
  return async request => {
    if (request.method !== 'GET') return new Response(null, {status: 405, headers: {Allow: 'GET', 'Cache-Control': 'no-store'}});
    const found = await resolveStop(request);
    if (found.status === 400) return json({error: '请选择行程中的地点'}, 400);
    if(found.status===409)return json({error:'行程已更新，请刷新后查看极光'},409);
    if (found.status === 404) return json({error: '找不到这个行程地点'}, 404);
    if (!found.trip.aurora) return json({error: '这条路线不提供极光参考'}, 404);
    const {stop} = found, timezone = found.trip.timezone || 'Atlantic/Reykjavik', key = stop.ll.join(','), existing = cache.get(key);
    if (existing && now() - Date.parse(existing.fetchedAt) < TTL) return json({...existing, stale: false});
    try {
      if (!pending.has(key)) {
        const operation = (async () => {
          const clouds = new URL('https://api.open-meteo.com/v1/forecast');
          clouds.search = new URLSearchParams({latitude: String(stop.ll[0]), longitude: String(stop.ll[1]), hourly: 'cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high', timezone, forecast_days: '4'}).toString();
          // Cloud cover is required. A Kp outage degrades to "cloud only" rather than failing the panel.
          const [cloudData, kpData] = await Promise.all([get(clouds), get('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json').then(normalizeKp).catch(() => [])]);
          const data = {fetchedAt: new Date(now()).toISOString(), timezone, kpAvailable: kpData.length > 0, nights: nights(normalizeClouds(cloudData, timezone), kpData)};
          if (!data.nights.length) throw new Error('No nights in range');
          cache.set(key, data); return data;
        })();
        pending.set(key, operation);
        operation.then(() => pending.delete(key), () => pending.delete(key));
      }
      return json({...await pending.get(key), stale: false});
    } catch {
      if (existing && now() - Date.parse(existing.fetchedAt) <= STALE_LIMIT) return json({...existing, stale: true});
      return json({error: '极光参考暂时无法更新，请稍后重试'}, 503);
    }
  };
}
