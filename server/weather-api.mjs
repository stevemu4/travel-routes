import {stopAt} from './trips.mjs';

const TTL = 30 * 60 * 1000;
const STALE_LIMIT = 24 * 60 * 60 * 1000;
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const time = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? value : null;
const fields = ['weather_code','temperature_2m_max','temperature_2m_min','precipitation_probability_max','wind_gusts_10m_max','sunrise','sunset'];
export function normalizeWeather(raw, fetchedAt, timezone='Atlantic/Reykjavik') {
  if (raw?.timezone !== timezone || !Array.isArray(raw.daily?.time) || !raw.daily.time.length || raw.daily.time.length > 16 || !raw.daily.time.every(date) || !time(raw.current?.time)) throw new Error('Invalid weather response');
  if (raw.current_units?.temperature_2m !== '°C' || raw.current_units?.wind_speed_10m !== 'm/s' || raw.daily_units?.wind_gusts_10m_max !== 'm/s') throw new Error('Unexpected weather units');
  for (const field of fields) if (!Array.isArray(raw.daily[field]) || raw.daily[field].length !== raw.daily.time.length) throw new Error('Incomplete daily weather');
  return {
    fetchedAt, timezone:raw.timezone,
    current:Object.fromEntries(['time','temperature_2m','apparent_temperature','weather_code','wind_speed_10m','wind_gusts_10m'].map(key => [key,key==='time'?time(raw.current[key]):number(raw.current[key])])),
    daily:raw.daily.time.map((day,i)=>({date:day,...Object.fromEntries(fields.map(key=>[key,key==='sunrise'||key==='sunset'?time(raw.daily[key][i]):number(raw.daily[key][i])]))})),
  };
}
export function makeWeatherApi({fetchImpl=fetch, now=()=>Date.now(),resolveStop=async request=>stopAt(new URL(request.url).searchParams)}={}) {
  const cache = new Map(), pending = new Map();
  const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':status===200&&!data.stale?'public, max-age=300':'no-store','X-Content-Type-Options':'nosniff'}});
  return async request => {
    if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET','Cache-Control':'no-store'}});
    const params=new URL(request.url).searchParams;
    const found=await resolveStop(request);
    if(found.status===400)return json({error:'请选择行程中的地点'},400);
    if(found.status===409)return json({error:'行程已更新，请刷新后查看天气'},409);
    if(found.status===404)return json({error:'找不到这个行程地点'},404);
    const {stop}=found,timezone=found.trip.timezone||'Atlantic/Reykjavik';
    const key=stop.ll.join(','), existing=cache.get(key);
    if(existing&&now()-Date.parse(existing.fetchedAt)<TTL)return json({...existing,stale:false});
    try {
      if(!pending.has(key)){
        const operation=(async()=>{
          const url=new URL('https://api.open-meteo.com/v1/forecast');
          url.search=new URLSearchParams({latitude:String(stop.ll[0]),longitude:String(stop.ll[1]),current:'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m',daily:fields.join(','),wind_speed_unit:'ms',timezone,forecast_days:'16'}).toString();
          const response=await fetchImpl(url,{signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});
          if(!response.ok)throw new Error('Weather provider unavailable');
          const data=normalizeWeather(await response.json(),new Date(now()).toISOString(),timezone);
          cache.set(key,data);return data;
        })();
        pending.set(key,operation);
        operation.then(()=>pending.delete(key),()=>pending.delete(key));
      }
      return json({...await pending.get(key),stale:false});
    }catch{
      if(existing&&now()-Date.parse(existing.fetchedAt)<=STALE_LIMIT)return json({...existing,stale:true});
      return json({error:'天气暂时无法更新，请稍后重试'},503);
    }
  };
}
