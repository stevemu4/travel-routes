import {catalogState} from './route-catalog.mjs';
import {routeState} from './route-edits.mjs';
import {trips} from './trips.mjs';
import {publicRoute} from './public-routes.mjs';
import {readPublishedJourneys} from './journeys.mjs';
// Separate read path: no account, admin, editing, AI or utility handlers are invoked.
export async function guestRead({store, request, json, fail}) {
  const url = new URL(request.url), path = url.pathname.replace(/\/$/, '');
  if (path.startsWith('/api/cloud/journeys')) {
    const result = await readPublishedJourneys(store, request, path.split('/')[4]);
    if (!result) fail(404, '这趟行程未公开或不存在');
    return json(result);
  }
  const catalog = await catalogState(store, request);
  const definitions = [...Object.keys(trips).map(publicRoute), ...catalog.custom];
  const visible = definitions.filter(t => catalog.access?.[t.slug]?.visibility !== 'private' && !catalog.archived.includes(t.slug));
  const clean = route => {const {prep, emergency, ...publicData} = route;return publicData;};
  if (path === '/api/cloud/routes') {
    const routes = await Promise.all(visible.map(async t => ({...clean(t), days:(await routeState(store, request, t.slug)).days, archived:false, visibility:'public', canManage:false})));
    return json({revision:catalog.revision, canEdit:false, guest:true, routes});
  }
  const slug = path.split('/')[4];
  if (!visible.some(t => t.slug === slug)) fail(404, '这趟行程未公开或不存在');
  if (path.endsWith('/access')) return json({allowed:true, visibility:'public', canManage:false});
  const state = await routeState(store, request, slug);
  return json({revision:state.revision, route:clean(state.route), days:state.days, updatedAt:state.updatedAt, canEdit:false, visibility:'public', guest:true});
}
