import {authenticatedResponse} from '../../server/auth-session.mjs';
import {getStore} from '@edgeone/pages-blob';
import {makeRatesApi} from '../../server/rates-api.mjs';
const rates=makeRatesApi();
export default async function onRequest({request}) {return authenticatedResponse(getStore('travel-sync-v1'),request,rates);}
