import { getStore } from '@edgeone/pages-blob';
import { makeApi } from '../../../server/sync-api.mjs';
import { adminNames } from '../../../server/admin-config.mjs';
import { aiConfig } from '../../../server/travel-ai.mjs';
export default async function onRequest({request,env={}}) {
  try { return await makeApi(getStore('travel-sync-v1'),{adminNames,aiOptions:{config:aiConfig({...process.env,...env})}})(request); }
  catch { return new Response(JSON.stringify({error:'云同步暂不可用，本机修改仍保留'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}); }
}
