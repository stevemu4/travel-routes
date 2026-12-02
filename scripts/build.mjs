import {toPublicTrip} from '../server/public-trip.mjs';
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const output = new URL("../dist/", import.meta.url);
const readJson = async (url) => JSON.parse(await readFile(url, "utf8"));
const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;");
const replaceAll = (template, values) => Object.entries(values).reduce(
  (html, [key, value]) => html.replaceAll(`{{${key}}}`, String(value)),
  template,
);
const clock = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);


const site = await readJson(new URL("../data/site.json", import.meta.url));
const trips = await Promise.all(site.routes.map((slug) => readJson(
  new URL(`../data/trips/${slug}.json`, import.meta.url),
)));

for (const trip of trips) {
  if (trip.visibility !== "public") {
    throw new Error(`Refusing to publish non-public trip: ${trip.slug || "unknown"}`);
  }
  if (trip.timezone !== undefined) { try { new Intl.DateTimeFormat("en", { timeZone: trip.timezone }); } catch { throw new Error(`Invalid timezone in ${trip.slug}`); } }
  if (trip.liveLinks !== undefined && (!Array.isArray(trip.liveLinks) || trip.liveLinks.length > 8 || trip.liveLinks.some((item) => !item?.label || !/^https:\/\//.test(item?.url || "")))) throw new Error(`Invalid live links in ${trip.slug}`);
  if (trip.prep !== undefined && (!Array.isArray(trip.prep) || trip.prep.length > 60 || trip.prep.some((item) => typeof item?.text !== "string" || !item.text.trim() || item.text.length > 200 || !["task", "item"].includes(item.kind) || (item.due !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(item.due))))) throw new Error(`Invalid prep list in ${trip.slug}`);
  if (trip.emergency !== undefined && (!Array.isArray(trip.emergency) || trip.emergency.some((item) => !item?.label || !item?.value || (item.url && !/^https?:\/\//.test(item.url)) || (item.tel && !/^\+?\d{2,15}$/.test(item.tel))))) throw new Error(`Invalid emergency list in ${trip.slug}`);
  if (!trip.slug || !Array.isArray(trip.days) || trip.days.length === 0) {
    throw new Error(`Invalid trip data: ${trip.slug || "unknown"}`);
  }
  if (trip.mapRegions !== undefined) {
    if (!Array.isArray(trip.mapRegions) || !trip.mapRegions.length || trip.mapRegions.length > 6) throw new Error(`Invalid map regions in ${trip.slug}`);
    const ids = new Set();
    for (const region of trip.mapRegions) {
      const b=region.bounds;
      if (!/^[a-z][a-z0-9-]{0,30}$/.test(region.id||'') || ['all','auto'].includes(region.id) || ids.has(region.id) || typeof region.label!=='string' || !region.label.trim() || region.label.length>30 || !Array.isArray(b) || b.length!==2 || b.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>90||Math.abs(p[1])>180) || b[0][0]>=b[1][0] || b[0][1]>=b[1][1]) throw new Error(`Invalid map region in ${trip.slug}`);
      ids.add(region.id);
    }
  }
  const stopIds = new Set();
  for (const day of trip.days) {
    if (!day.d || !day.t || !Array.isArray(day.s) || day.s.length === 0) {
      throw new Error(`Invalid day in ${trip.slug}`);
    }
    if (day.start !== undefined && !clock(day.start)) throw new Error(`Invalid start time in ${trip.slug}: ${day.d}`);
    if (!/^\d{1,2}\/\d{1,2}(\s|$)/.test(day.d)) throw new Error(`Day label must begin with M/D in ${trip.slug}: ${day.d}`);
    for (const stop of day.s) {
      if (!/^stop-[a-z0-9-]{1,80}$/.test(stop.id || "") || stopIds.has(stop.id)) throw new Error(`Missing or duplicate stable stop id in ${trip.slug}`);
      stopIds.add(stop.id);
      if (!stop.n || (stop.ll !== null && (!Array.isArray(stop.ll) || stop.ll.length !== 2 || !stop.ll.every(Number.isFinite) || Math.abs(stop.ll[0]) > 90 || Math.abs(stop.ll[1]) > 180))) {
        throw new Error(`Invalid stop in ${trip.slug}: ${stop.n || "unnamed"}`);
      }
      for (const key of ["drive", "stay"]) {
        if (stop[key] !== undefined && (!Number.isInteger(stop[key]) || stop[key] < 0 || stop[key] > 1440)) throw new Error(`Invalid ${key} minutes in ${trip.slug}: ${stop.n}`);
      }
      if (stop.pri !== undefined && stop.pri !== "opt") throw new Error(`Invalid priority in ${trip.slug}: ${stop.n}`);
      if (stop.close !== undefined && !clock(stop.close)) throw new Error(`Invalid closing time in ${trip.slug}: ${stop.n}`);
      // Booking references and private contacts belong in the members-only kit, never in public trip JSON.
      for (const key of Object.keys(stop)) if (!["id", "n", "ll", "x", "bed", "drive", "stay", "pri", "close"].includes(key)) throw new Error(`Unknown public stop field "${key}" in ${trip.slug}: ${stop.n}`);
    }
  }
}
const publicTrips = await Promise.all(trips.map(async (trip) => {
  const result = toPublicTrip(trip);
  let meta;
  try { meta = await readJson(new URL(`../data/destinations/${trip.slug}.json`, import.meta.url)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (meta) {
    const categoryIds = new Set(meta.categories.map(category => category.id));
    result.destination = { label: meta.label, english: meta.english, image: meta.image, imageAlt: meta.imageAlt, intro: meta.intro, categories: meta.categories.map(({id,label}) => ({id,label})) };
    result.days.forEach(day => day.s.forEach(stop => {
      const entry = meta.stops.find(item => item.name === stop.n);
      if (!entry || !categoryIds.has(entry.category)) throw new Error(`Missing category for ${stop.n}`);
      stop.category = entry.category;
      stop.placeId = entry.placeId;
      stop.placeName = entry.placeName;
      if (entry.image) { stop.image = entry.image; stop.imageAlt = entry.imageAlt; stop.credit = entry.credit; stop.source = entry.source; }
    }));
  }
  return result;
}));

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(new URL("../assets/", import.meta.url), new URL("assets/", output), { recursive: true });

await (await import('./build-guide.mjs')).buildFaroeGuide(output);

const homeTemplate = await readFile(new URL("../templates/home.html", import.meta.url), "utf8");
// The homepage is the journey index; destination details stay inside each trip.
const chronologicalTrips = [...publicTrips].sort((a, b) => {
  const start = trip => { const [month, day] = trip.days[0].d.match(/\d+/g).map(Number); return Date.UTC(trip.year, month - 1, day); };
  return start(a) - start(b) || a.slug.localeCompare(b.slug);
});
const homeHtml = replaceAll(homeTemplate, {
  SITE_TITLE: escapeHtml(site.title),
  SITE_HEADLINE: escapeHtml(site.headline).replace("把旅程", '把旅程<br class="m-only">'),
  SITE_DESCRIPTION: escapeHtml(site.description),
  SITE_URL: escapeHtml(site.origin),
  SITE_SOCIAL_IMAGE: escapeHtml(new URL(site.socialImage, site.origin).href),
  LAST_UPDATED: escapeHtml(site.lastUpdated),
  ROUTE_CARDS: '<p class="catalog-loading">正在读取公开行程…</p>',
  ROUTE_COUNT: '—',
});
await writeFile(new URL("index.html", output), homeHtml);

const tripTemplate = await readFile(new URL("../templates/trip.html", import.meta.url), "utf8");
// Export reads only an explicit subset of already-public itinerary data.
await writeFile(new URL('assets/itinerary-data.js',output),'window.TRAVEL_EXPORT_ROUTES = [];\n');

const genericTrip={...publicTrips[0],slug:'trip',title:'正在载入旅程…',shortTitle:'旅程',pageTitle:'旅行安排',description:'旅行安排',socialImage:'/assets/favicon.png',summary:'',dateRange:'',totalDistance:'',destination:{english:'JOURNEY'},days:[]};
for (const trip of [...publicTrips,genericTrip]) {
  const directory = new URL(`${trip.slug}/`, output);
  await mkdir(directory, { recursive: true });
  const tripHtml = replaceAll(tripTemplate, {
    DESTINATION_ENGLISH: escapeHtml(trip.destination?.english || trip.slug.toUpperCase()),
    TRIP_DESCRIPTION: escapeHtml(trip.description),
    TRIP_GUIDE_LINK: trip.slug==='faroe'?'<a class="faroe-guide-entry" href="/faroe/guide/" aria-label="打开完整攻略与景点照片"><span class="guide-entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14"/><path d="M6 9h3m-3 4h3m6-4h3m-3 4h3"/></svg></span><span class="guide-entry-copy"><span class="guide-entry-kicker">行前必读</span><strong>完整攻略</strong><span class="guide-entry-description">住宿 · 交通 · 费用 · 景点照片</span><span class="guide-entry-cta">打开攻略 <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h12m-5-5 5 5-5 5"/></svg></span></span></a>':'',
    PAGE_TITLE: escapeHtml(trip.pageTitle),
    TRIP_TITLE: escapeHtml(trip.title),
    TRIP_SHORT_TITLE: escapeHtml(trip.shortTitle),
    TRIP_SLUG: escapeHtml(trip.slug),
    TRIP_DAYS: trip.days.length,
    TRIP_STOPS: trip.days.reduce((n, day) => n + day.s.length, 0),
    TRIP_DISTANCE: escapeHtml(trip.totalDistance),
    DATE_RANGE: escapeHtml(trip.dateRange),
    TIMEZONE_LABEL: escapeHtml(trip.timezoneLabel || "当地时间"),
    TRIP_SUMMARY: escapeHtml(trip.summary),
    TRIP_URL: escapeHtml(new URL(`/${trip.slug}/`, site.origin).href),
    TRIP_SOCIAL_IMAGE: escapeHtml(new URL(trip.socialImage, site.origin).href),
  }).replace("__TRIP_JSON__", (trip.slug==='trip'?'null;window.TRAVEL_DYNAMIC_ROUTE=true':JSON.stringify(trip).replaceAll("<", "\\u003c")));
  await writeFile(new URL("index.html", directory), tripHtml);
}

for (const file of ["404.html", "offline.html", "robots.txt"]) {
  await cp(new URL(`../${file}`, import.meta.url), new URL(file, output));
}

console.log(`Built ${trips.length} route(s) at ${fileURLToPath(output)}`);

const planner=await readFile(new URL('../templates/planner-fragment.html',import.meta.url),'utf8');
const account=await readFile(new URL('../templates/cloud-account.html',import.meta.url),'utf8');
const expenseRoutes='[]';
await mkdir(new URL('plan/',output),{recursive:true});
await writeFile(new URL('plan/index.html',output),`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>我的旅行 · Travel Routes</title><link rel="icon" href="/assets/favicon.png"><link rel="modulepreload" href="/assets/cloud.js?v=11"><link rel="modulepreload" href="/assets/sync-merge.js"><link rel="stylesheet" href="/assets/cloud.css?v=7"><link rel="stylesheet" href="/assets/expenses.css?v=8"></head><body><script>window.TRAVEL_PUBLIC_ROUTES=${expenseRoutes};</script><script src="/assets/expenses-core.js?v=4"></script>${account}${planner}<script src="/assets/ledger-merge.js?v=1"></script><script src="/assets/shared-ledgers.js?v=2"></script><script src="/assets/receipts.js"></script><script src="/assets/expenses.js?v=11"></script><script src="/assets/fx-assist.js?v=1"></script><script src="/assets/cloud-bootstrap.js?v=5"></script></body></html>`);
await mkdir(new URL('expenses/',output),{recursive:true});
await writeFile(new URL('expenses/index.html',output),`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>旅行账本 · Travel Routes</title><link rel="icon" href="/assets/favicon.png"><link rel="modulepreload" href="/assets/cloud.js?v=11"><link rel="modulepreload" href="/assets/sync-merge.js"><link rel="stylesheet" href="/assets/cloud.css?v=7"><link rel="stylesheet" href="/assets/expenses.css?v=8"></head><body data-expenses-page="standalone"><script>window.TRAVEL_PUBLIC_ROUTES=${expenseRoutes};</script><script src="/assets/expenses-core.js?v=4"></script>${account}${planner.replace('<div id="travel-directions"','<div hidden id="travel-directions"')}<script src="/assets/ledger-merge.js?v=1"></script><script src="/assets/shared-ledgers.js?v=2"></script><script src="/assets/receipts.js"></script><script src="/assets/expenses.js?v=11"></script><script src="/assets/fx-assist.js?v=1"></script><script src="/assets/cloud-bootstrap.js?v=5"></script></body></html>`);

// Members-only kit page. It ships only public route outlines; private content is loaded at runtime
// from this browser's storage and the authenticated API, never rendered at build time.
const kitTemplate=await readFile(new URL('../templates/kit.html',import.meta.url),'utf8');
const kitRoutes='[]';
await mkdir(new URL('kit/',output),{recursive:true});
await writeFile(new URL('kit/index.html',output),kitTemplate.replace('__KIT_ROUTES__',kitRoutes));

await mkdir(new URL('memos/',output),{recursive:true});
const memoTemplate=await readFile(new URL('../templates/memos.html',import.meta.url),'utf8');
await writeFile(new URL('memos/index.html',output),memoTemplate);

const admin=await readFile(new URL('../templates/admin.html',import.meta.url),'utf8');
await mkdir(new URL('admin/',output),{recursive:true});
await writeFile(new URL('admin/index.html',output),`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>管理台 · 旅行站</title><link rel="icon" href="/assets/favicon.png"><link rel="modulepreload" href="/assets/cloud.js?v=11"><link rel="modulepreload" href="/assets/sync-merge.js"><link rel="stylesheet" href="/assets/cloud.css?v=7"><meta name="theme-color" content="#EDF3F9"><link rel="stylesheet" href="/assets/soft-ui.css"><link rel="stylesheet" href="/assets/porcelain-ui.css"><link rel="stylesheet" href="/assets/admin.css?v=2"><link rel="stylesheet" href="/assets/admin-ai.css"></head><body data-admin-page>${admin.replace('__ACCOUNT__',account)}<script src="/assets/expenses-core.js?v=4"></script>${planner.replace('<div id="travel-directions"','<div hidden id="travel-directions"')}<script src="/assets/admin.js?v=1"></script><script src="/assets/admin-ai.js"></script><script src="/assets/admin-budget.js"></script><script src="/assets/cloud-bootstrap.js?v=5"></script></body></html>`);

// A single navigation implementation for route, kit, planner and ledger pages.
const navSlugs=JSON.stringify(publicTrips.map(t=>t.slug));
for(const path of [...publicTrips.map(t=>t.slug+'/'), 'trip/', 'kit/', 'expenses/', 'plan/', 'memos/']) {
  const file=new URL(path+'index.html',output);
  let html=await readFile(file,'utf8');
  html=html.replace(/<meta name="theme-color"[^>]*>/g,'').replace('</head>','<meta name="theme-color" content="#EDF3F9"></head>');
  html=html.replace('</head>','<script src="/assets/catalog-data.js"></script><link rel="stylesheet" href="/assets/journey-nav.css"><link rel="stylesheet" href="/assets/journey-theme.css"><link rel="stylesheet" href="/assets/soft-ui.css"><link rel="stylesheet" href="/assets/porcelain-ui.css"><script src="/assets/journey-nav.js" defer></script></head>');
  html=html.replace(/<a class="brand"[\s\S]*?<\/a>/,'');
  html=html.replace(/<body([^>]*)>/,'<body$1><a class="brand journey-home" href="/" aria-label="返回旅行路线首页"><span class="brand-mark" aria-hidden="true">↗</span><span>Travel routes</span></a>');
  html=html.replace('</body>',`<nav id="journey-nav" aria-label="旅行主导航" data-routes='${navSlugs}'><a data-section="trip" aria-label="行程" href="/${publicTrips[0].slug}/"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/></svg><span class="journey-nav-copy"><strong>行程</strong><small aria-hidden="true">每日路线</small></span></a><a data-section="checklist" aria-label="清单" href="/kit/?trip=${publicTrips[0].slug}#checklist"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="m7 9 1 1 2-3m3 2h4m-10 6 1 1 2-3m3 2h4"/></svg><span class="journey-nav-copy"><strong>清单</strong><small aria-hidden="true">行前准备</small></span></a><a data-section="ledger" aria-label="账本" href="/expenses/?trip=${publicTrips[0].slug}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18m4-13h4m-4 4h4m-4 4h4"/></svg><span class="journey-nav-copy"><strong>账本</strong><small aria-hidden="true">消费与结算</small></span></a><a data-section="memos" data-memo-link aria-label="备忘录" href="/memos/?trip=${publicTrips[0].slug}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14v13l-5 5H5zM14 21v-5h5M8 8h8M8 12h5"/></svg><span class="journey-nav-copy"><strong>备忘</strong><small aria-hidden="true">随手记录</small></span></a><a data-section="emergency" aria-label="应急" href="/kit/?trip=${publicTrips[0].slug}#emergency"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7zM12 8v8m-4-4h8"/></svg><span class="journey-nav-copy"><strong>应急</strong><small aria-hidden="true">紧急联系</small></span></a></nav></body>`);
  await writeFile(file,html);
}

// A directly usable sandbox with synthetic bills. Clone the real UI, but isolate storage
// and omit the account client so demo edits cannot be uploaded to a real account.
let demoHtml=await readFile(new URL('expenses/index.html',output),'utf8');
demoHtml=demoHtml.replace('window.TRAVEL_PUBLIC_ROUTES=[];', 'window.TRAVEL_PUBLIC_ROUTES='+JSON.stringify([{slug:'iceland',title:'冰岛旅行 · 示例',year:2026,timezone:'Atlantic/Reykjavik',days:Array.from({length:7},(_,i)=>({d:'10/'+(i+2),t:'示例第 '+(i+1)+' 天'}))}])+';').replace('<script src="/assets/catalog-data.js"></script>','').replace('data-expenses-page="standalone"','data-expenses-page="standalone" data-expenses-demo')
  .replace(account,'<section id="travel-account" aria-label="示例预览"><div class="account-toolbar"><span class="ex-demo-badge">示例模式 · 独立示例数据 · 可直接试记账</span></div></section>')
  .replace("const guestStorageKey='travel-routes-prototype-trips-v1'","const guestStorageKey='travel-routes-demo-ledgers-v1'")
  .replace(/<link rel="modulepreload"[^>]+>/g,'')
  .replace('<script src="/assets/cloud-bootstrap.js?v=5"></script>','')
  .replace('<script src="/assets/expenses.js?v=11"></script>','<script src="/assets/expenses-demo.js"></script><script src="/assets/expenses.js?v=11"></script>');
await mkdir(new URL('expenses/demo/',output),{recursive:true});
await writeFile(new URL('expenses/demo/index.html',output),demoHtml);

// Public shells load personal memo content only at runtime.
for(const path of ['memos/']) {
 const file=new URL(path+'index.html',output);
 let html=await readFile(file,'utf8');
 html=html.replace('</head>','<script src="/assets/memos-core.js" defer></script><script src="/assets/memos-store.js" defer></script></head>');
 await writeFile(file,html);
}

// Personal journeys are authenticated data-only shells; never serialize private content into assets.
for(const path of ['create/','journeys/','discover/','journey/']) {
 await mkdir(new URL(path,output),{recursive:true});
 await cp(new URL('../templates/journey-studio.html',import.meta.url),new URL(path+'index.html',output));
}

// Shared login shell contains no itinerary data. Every other HTML document has a
// secondary browser guard for Back/Forward and restored tabs; middleware is authoritative.
await mkdir(new URL('login/',output),{recursive:true});
await cp(new URL('../templates/login.html',import.meta.url),new URL('login/index.html',output));
const sharedHead = '<link rel="stylesheet" href="/assets/motion-tokens.css"><script src="/assets/motion-core.js" defer></script>';
async function protectPages(directory) {
  for (const entry of await readdir(directory,{withFileTypes:true})) {
    const file=new URL(entry.name+(entry.isDirectory()?'/':''),directory);
    if(entry.isDirectory()) { await protectPages(file); continue; }
    if(!entry.name.endsWith('.html')) continue;
    let html=await readFile(file,'utf8');
    if(!/<link\b[^>]*\brel=["']icon["']/i.test(html))html=html.replace('</head>','<link rel="icon" href="/assets/favicon.png"></head>');
    if(!html.includes('/assets/motion-tokens.css')) html=html.replace('</head>',sharedHead+'</head>');
    if(file.href!==new URL('login/index.html',output).href) html=html.replace(/<html([^>]*)>/,'<html$1 data-session-pending>').replace('<head>','<head><style>html[data-session-pending] body{visibility:hidden!important}</style><link rel="stylesheet" href="/assets/session-gate.css"><script src="/assets/session-gate.js"></script>');
    await writeFile(file,html);
  }
}
await protectPages(output);

// Prebuilt read-only shells avoid response-body rewriting in EdgeOne middleware.
const {guestHtml}=await import('../server/guest-policy.mjs');
for(const path of ['index.html','iceland/index.html','brussels/index.html','paris/index.html','faroe/index.html','faroe/guide/index.html','trip/index.html','journey/index.html','discover/index.html','assets/photo-credits.html']) {
  const target=new URL('guest/'+path,output);await mkdir(new URL('./',target),{recursive:true});
  await writeFile(target,guestHtml(await readFile(new URL(path,output),'utf8')));
}


// Must run before the offline manifest is built, so the worker lists the final URLs.
const {versionAssets}=await import("./version-assets.mjs");
const versions=await versionAssets(output);
console.log(`Stamped ${versions.stamped} asset reference(s) with content hashes`);

const {buildOfflineWorker}=await import("./offline-packs.mjs");
await buildOfflineWorker(output,publicTrips);
