// This cookie opts into public read-only browsing. It never authenticates a user.
export const guestCookie = '__Host-travel_guest';
export const isGuestRequest = request => (request.headers.get('cookie') || '').split(';').some(v => v.trim() === guestCookie + '=1');
export function guestApiAllowed(request) {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url), path = url.pathname.replace(/\/$/, '');
  if (path === '/api/cloud/routes') return !url.searchParams.has('scope') || url.searchParams.get('scope') === 'public';
  if (/^\/api\/cloud\/routes\/[a-z0-9-]{1,80}(?:\/access)?$/.test(path)) return true;
  if (path === '/api/cloud/journeys') return url.searchParams.get('scope') === 'public';
  return /^\/api\/cloud\/journeys\/j-[a-f0-9-]{36}$/.test(path);
}
const scripts = new Set(['motion-core.js','session-gate.js','site.js','catalog-data.js','route-catalog.js','public-journeys.js','travel-navigation.js','route-data.js','trip.js','map-tiles.js','journey-nav.js','journey-studio.js','journey-experience.js','vendor/leaflet-1.9.4/leaflet.js']);
export const guestScriptAllowed = path => path.startsWith('/assets/') && scripts.has(path.slice(8));
export function guestPageAllowed(path, url) {
  if (['/','/index.html','/discover/','/discover/index.html','/assets/photo-credits.html'].includes(path)) return true;
  if (/^\/(iceland|brussels|paris|faroe)(?:\/|\/index\.html)?$/.test(path)) return true;
  if (/^\/faroe\/guide(?:\/|\/index\.html)?$/.test(path)) return true;
  if (/^\/trip(?:\/|\/index\.html)?$/.test(path)) return /^[a-z0-9-]{1,80}$/.test(url.searchParams.get('trip') || '');
  if (/^\/journey(?:\/|\/index\.html)?$/.test(path)) return /^j-[a-f0-9-]{36}$/.test(url.searchParams.get('id') || '');
  if (guestScriptAllowed(path)) return true;
  return /^\/assets\/[a-zA-Z0-9_./-]+\.(?:css|png|jpg|jpeg|webp|svg|woff2?)$/.test(path) && !path.includes('..');
}
export function guestHtml(html) {
  const toolStyles=new Set(['weather','trip-live','trip-export','route-editor','travel-ai','route-visibility','date-picker']);
  return html.replace(/<!-- member-tools -->[\s\S]*?<!-- \/member-tools -->/g,'').replace(/<link\b[^>]*href="\/assets\/([\w-]+)\.css(?:\?[^"]*)?"[^>]*>/g,(tag,name)=>toolStyles.has(name)?'':tag).replace(/<html\b/, '<html data-guest-mode')
    .replace(/<head>/i, '<head><script>window.TRAVEL_GUEST=true;</script>')
    .replace(/href="\/((?:(?:iceland|brussels|paris|faroe|trip|journey|discover)(?:\/[^"]*)?)|(?:#[^"]*)?)"/g, 'href="/guest/$1"')
    .replace(/<script\b[^>]*\bsrc="([^"?]+)(?:\?[^\"]*)?"[^>]*>\s*<\/script>/g, (tag, path) => guestScriptAllowed(path) ? tag : '');
}
