import {normalizeWeather} from './weather-api.mjs';
export async function journeyWeather({store,now,fetchImpl=fetch},place,timezone='UTC'){
 const key=`journey-weather/v1/${place.lat},${place.lon}/${timezone}`;
 const cached=await store.get(key,{type:'json'});
 if(cached&&now()-Date.parse(cached.fetchedAt)<1800000)return {...cached,stale:false};
 try{
  const url=new URL('https://api.open-meteo.com/v1/forecast');
  url.search=new URLSearchParams({latitude:place.lat,longitude:place.lon,timezone,forecast_days:'16',wind_speed_unit:'ms',current:'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m',daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset'}).toString();
  const response=await fetchImpl(url,{signal:AbortSignal.timeout(8000),redirect:'error'});if(!response.ok)throw new Error('weather unavailable');
  const data=normalizeWeather(await response.json(),new Date(now()).toISOString(),timezone);await store.setJSON(key,data);return {...data,stale:false};
 }catch{if(cached&&now()-Date.parse(cached.fetchedAt)<86400000)return {...cached,stale:true};return {unavailable:true};}
}
