import {authenticatedResponse} from '../../server/auth-session.mjs';
import {makeWeatherApi} from '../../server/weather-api.mjs';
import {getStore} from '@edgeone/pages-blob';
import {authorizedEditedStop} from '../../server/route-edits.mjs';
const handler=makeWeatherApi({resolveStop:request=>authorizedEditedStop(getStore('travel-sync-v1'),request)});
export default async function onRequest({request}) {try{return await authenticatedResponse(getStore('travel-sync-v1'),request,handler);}catch{return new Response(JSON.stringify({error:'暂时无法读取最新行程，请稍后重试'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}}
