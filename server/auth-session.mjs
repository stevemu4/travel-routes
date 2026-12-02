import {createHash} from 'node:crypto';
const hash = value => createHash('sha256').update(value).digest('hex');
export async function sessionUser(store, request, now = Date.now) {
  const raw = (request.headers.get('cookie') || '').split(';').map(v => v.trim()).find(v => v.startsWith('__Host-travel_session='))?.slice('__Host-travel_session='.length);
  if (!raw || !/^[a-zA-Z0-9_-]{43}$/.test(raw)) return null;
  const read = key => store.get(key, {type:'json', consistency:'strong'});
  const sessionKey = 'sessions/' + hash(raw), session = await read(sessionKey);
  if (!session || session.expiresAt <= now()) return null;
  const [user, access] = await Promise.all([read('users/' + session.accountKey), read('account-status/' + session.userId)]);
  if (!user || user.id !== session.userId || user.authVersion !== session.authVersion) return null;
  if (access?.disabled || (session.accessVersion || null) !== (access?.version || null)) return null;
  return {user, sessionKey};
}
export async function authenticatedResponse(store, request, handler) {
  try {
    if (!await sessionUser(store, request)) return Response.json({error:'请先登录旅行站'}, {status:401, headers:{'Cache-Control':'private, no-store'}});
    const result = await handler(request), headers = new Headers(result.headers);
    headers.set('Cache-Control','private, no-store'); headers.set('Vary','Cookie');
    return new Response(result.body, {status:result.status, headers});
  } catch { return Response.json({error:'暂时无法验证登录，请稍后重试'}, {status:503, headers:{'Cache-Control':'private, no-store'}}); }
}
