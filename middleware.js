import {staticCacheControl} from './server/static-cache.mjs';
import {isGuestRequest,guestApiAllowed,guestPageAllowed} from './server/guest-policy.mjs';
// Signed-in users retain existing permissions; guests have an explicit read-only allowlist.
// Verify the opaque session against the account store on EVERY request: revocation,
// password recovery and account suspension must take effect without a JWT delay.
const publicFiles = new Set(['/login', '/login/', '/login/index.html', '/assets/login.js',
  '/assets/login.css', '/assets/motion-tokens.css', '/assets/motion-core.js', '/assets/favicon.png', '/assets/icon-512.png',
  '/assets/apple-touch-icon.png', '/assets/manifest.webmanifest', '/sw.js', '/robots.txt']);
const accountPaths = new Set(['me', 'login', 'register', 'recover', 'logout', 'guest']);
function privateResponse(response,request) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', (response.ok&&request&&staticCacheControl(request))||'private, no-store, max-age=0');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Vary', [...new Set((headers.get('Vary') || '').split(',').map(v => v.trim()).filter(Boolean).concat('Cookie'))].join(', '));
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}
function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json; charset=utf-8'}});
}
async function handleRequest({request, next}, fetchSession) {
  const url = new URL(request.url);
  const auth = url.pathname.match(/^\/api\/cloud\/([^/]+)\/?$/);
  // The Cloud API verifies sessions and guest permissions itself, including direct calls.
  if (url.pathname.startsWith('/api/cloud/') || publicFiles.has(url.pathname) || auth && accountPaths.has(auth[1])) return privateResponse(await next(),request);
  const deny = (unavailable = false) => {
    if (unavailable) return privateResponse(jsonResponse({error: '暂时无法验证登录，请稍后重试。'}, 503));
    if (request.headers.get('Sec-Fetch-Mode') === 'navigate' || /text\/html/i.test(request.headers.get('Accept') || '')) {
      return privateResponse(new Response(null, {status: 303, headers: {Location: '/login/?next=' + encodeURIComponent(url.pathname + url.search)}}));
    }
    return privateResponse(jsonResponse({error: '请先登录旅行站', login: '/login/'}, 401));
  };
  const rawPath=decodeURIComponent(url.pathname).replace(/\/+/g,'/');
  const guestPage=rawPath==='/guest'||rawPath.startsWith('/guest/');
  const path=guestPage?(rawPath.slice(6)||'/'):rawPath;
  const match=path.match(/^\/(iceland|brussels|paris|faroe)(?:\/|\.html?$|$)/);
  const slug=match?.[1]||(/^\/(?:trip|kit|expenses|memos)(?:\/|\/index\.html)?$/.test(path)?url.searchParams.get('trip'):null);
  let routeChecked=false;
  const session = (request.headers.get('cookie') || '').split(';').map(v => v.trim()).find(v => /^__Host-travel_session=[a-zA-Z0-9_-]{43}$/.test(v));
  let guest = isGuestRequest(request);
  if (!session && !guest) return deny();
  // Only contact this deployment. Never follow a redirect with a session cookie.
  if(session) try {
    const result = await fetchSession(new URL('/api/cloud/me'+(slug?'?trip='+encodeURIComponent(slug):''), url.origin).href, {
      headers: {Cookie: session, Accept: 'application/json'}, cache: 'no-store',
      redirect: 'error'
    });
    if(result.status===404||result.status===403)return privateResponse(jsonResponse({error:'找不到这趟旅行或没有访问权限'},404));
    if (!result.ok) return deny(true);
    const {user,access} = await result.json();
    if (!user || typeof user.id !== 'string' || typeof user.name !== 'string') {if(!guest)return deny();}
    else {guest=false;if(slug){if(!access?.allowed)return deny(true);routeChecked=true;}}
  } catch { return deny(true); }
  if(guestPage&&!guest)return privateResponse(new Response(null,{status:303,headers:{Location:path+url.search}}));
  const guestHeaders = guest ? {Cookie:(session?session+'; ':'')+'__Host-travel_guest=1',Accept:'application/json'} : {Cookie:session,Accept:'application/json'};
  if(guest){
    if(request.method!=='GET' || !(guestApiAllowed(request)||guestPageAllowed(path,url)))return privateResponse(jsonResponse({error:'访客只能查看公共行程，请登录后使用其他功能',login:'/login/'},403));
    if(/^\/journey(?:\/|\/index\.html)?$/.test(path)){
      const result=await fetchSession(new URL('/api/cloud/journeys/'+encodeURIComponent(url.searchParams.get('id')),url.origin).href,{headers:guestHeaders,cache:'no-store',redirect:'error'});
      if(result.status===404||result.status===403)return privateResponse(jsonResponse({error:'这趟行程未公开或不存在'},404));
      if(!result.ok)return deny(true);
    }
  }
  if(slug&&!routeChecked){
    try{
      const access=await fetchSession(new URL('/api/cloud/routes/'+encodeURIComponent(slug)+'/access',url.origin).href,{headers:guestHeaders,cache:'no-store',redirect:'error'});
      if(access.status===404||access.status===403)return privateResponse(jsonResponse({error:'找不到这趟旅行或没有访问权限'},404));
      if(!access.ok||!(await access.json()).allowed)return deny(true);
    }catch{return deny(true);}
  }
  // EdgeOne's next() forwards the origin response without exposing its HTML body.
  // Serve prebuilt guest shells, while checking current public access above.
  if(guest&&!guestPage&&(!path.startsWith('/assets/')||path==='/assets/photo-credits.html')&&!path.startsWith('/api/'))return privateResponse(new Response(null,{status:303,headers:{Location:'/guest'+(path==='/'?'/':path)+url.search}}));
  return privateResponse(await next(),request);
}
// EdgeOne catches uncaught middleware errors and continues to origin. Always fail closed here.
export async function middleware(context, fetchSession = fetch) {
  try { return await handleRequest(context, fetchSession); }
  catch { return new Response('Authentication unavailable', {status: 503, headers: {'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store'}}); }
}
export const config = {
  matcher: ['/:path*']
};
