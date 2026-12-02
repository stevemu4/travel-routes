import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {JSDOM} from "jsdom";

const root = new URL("../", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("site registry builds the homepage route card", async () => {
  const site = await readJson("data/site.json");
  const html = await readFile(new URL("dist/index.html", root), "utf8");
  assert.deepEqual(site.routes, ["iceland", "brussels", "paris", "faroe"]);
  assert.match(html, /catalog-data.js/);
  assert.doesNotMatch(html, /href="\/(?:brussels|iceland)\/"/);
  const page = new JSDOM(html);
  assert.equal(page.window.document.querySelector('h1').textContent, site.headline);
  page.window.close();
  assert.doesNotMatch(html, /{{[A-Z_]+}}/);
});

test("Iceland data remains complete and renders from structured data", async () => {
  const trip = await readJson("data/trips/iceland.json");
  const html = await readFile(new URL("dist/iceland/index.html", root), "utf8");
  assert.equal(trip.days.length, 7);
  assert.equal(trip.days.reduce((count, day) => count + day.s.length, 0), 31);
  assert.match(html, /window\.TRIP = /);
  assert.match(html, /2026\/10\/2 – 10\/8/);
  assert.doesNotMatch(html, /__TRIP_JSON__|{{[A-Z_]+}}/);
});

test("all route coordinates and required labels are valid", async () => {
  const site = await readJson("data/site.json");
  for (const slug of site.routes) {
    const trip = await readJson(`data/trips/${slug}.json`);
    for (const day of trip.days) {
      assert.ok(day.d && day.t && day.km);
      for (const stop of day.s) {
        assert.ok(stop.n && stop.x);
        if(stop.ll === null) continue;
        assert.equal(stop.ll.length, 2);
        assert.ok(stop.ll.every(Number.isFinite));
      }
    }
  }
});

test("homepage and trip page share the Travel design system", async () => {
  const home = await readFile(new URL("dist/index.html", root), "utf8");
  const trip = await readFile(new URL("dist/iceland/index.html", root), "utf8");
  const base = await readFile(new URL("dist/assets/base.css", root), "utf8");
  assert.match(home, /\/assets\/base\.css/);
  assert.match(trip, /\/assets\/base\.css/);
  assert.match(home, /class="travel-brand" href="\/"/);
  assert.match(trip, /class="brand journey-home"/);
  assert.match(base, /--radius-lg/);
});

test("mobile map and itinerary controls are built as shared behavior", async () => {
  const trip = await readFile(new URL("dist/iceland/index.html", root), "utf8");
  const script = await readFile(new URL("dist/assets/trip.js", root), "utf8");
  const styles = await readFile(new URL("dist/assets/trip.css", root), "utf8");
  assert.match(trip, /data-view="map"/);
  assert.match(trip, /data-view="list"/);
  assert.match(script, /setMobileView/);
  assert.match(script, /daychip/);
  assert.match(styles, /data-mobile-view="list"/);
});

test("share metadata, route deep links, and brand assets are published", async () => {
  const home = await readFile(new URL("dist/index.html", root), "utf8");
  const trip = await readFile(new URL("dist/iceland/index.html", root), "utf8");
  const script = await readFile(new URL("dist/assets/trip.js", root), "utf8");
  const manifest = await readJson("assets/manifest.webmanifest");
  const homeCard = await readFile(new URL("dist/assets/og-home.png", root));
  const tripCard = await readFile(new URL("dist/assets/og-iceland.png", root));
  assert.match(home, /og-home\.png/);
  assert.match(trip, /og-iceland\.png/);
  assert.match(home, /rel="manifest"/);
  assert.match(trip, /id="sharebtn"/);
  assert.match(script, /URLSearchParams/);
  assert.match(trip, /src="\/assets\/trip-export\.js/);
  const shareScript = await readFile(new URL("dist/assets/trip-export.js", root), "utf8");
  assert.match(shareScript, /navigator\.share/);
  assert.equal(manifest.start_url, "/");
  assert.deepEqual([...homeCard.subarray(1, 4)], [80, 78, 71]);
  assert.deepEqual([...tripCard.subarray(1, 4)], [80, 78, 71]);
});

test("network-only shell, graceful map fallback, and route-data boundary are present", async () => {
  const trip = await readFile(new URL("dist/iceland/index.html", root), "utf8");
  const tripScript = await readFile(new URL("dist/assets/trip.js", root), "utf8");
  const siteScript = await readFile(new URL("dist/assets/site.js", root), "utf8");
  const worker = await readFile(new URL("dist/sw.js", root), "utf8");
  const sourceTrip = await readJson("data/trips/iceland.json");
  assert.equal(sourceTrip.visibility, "public");
  assert.doesNotMatch(trip, /"visibility"|privateNotes|privateMemo/);
  assert.match(tripScript, /map-unavailable/);
  assert.match(tripScript, /aria-controls/);
  assert.match(siteScript, /serviceWorker\.register/);
  assert.doesNotMatch(worker, /const PACKS/);
  assert.match(worker, /请联网后登录旅行站/);
});

test("crawler policy disallows indexing", async () => {
  const robots = await readFile(new URL("dist/robots.txt", root), "utf8");
  assert.match(robots, /Disallow: \/\s*$/);
});

test('expenses have a standalone navigation entry and every published journey links its own context',async()=>{
  const home=await readFile(new URL('dist/index.html',root),'utf8');const expenses=await readFile(new URL('dist/expenses/index.html',root),'utf8');const site=await readJson('data/site.json');
  const page=new JSDOM(home);const nav=page.window.document.querySelector('.travel-header');
  assert.deepEqual([...nav.querySelectorAll('.travel-links>a')].map(a=>a.getAttribute('href')),['/','/journeys/','/create/']);
  assert.match(nav.querySelector('.travel-menu a[href="/expenses/"]').textContent,/旅行账本/);
  page.window.close();
  assert.match(expenses,/data-expenses-page="standalone"/);assert.match(expenses,/<div hidden id="travel-directions"/);assert.doesNotMatch(expenses,/{{[A-Z_]+}}/);
  for(const slug of site.routes){const trip=await readFile(new URL('dist/'+slug+'/index.html',root),'utf8');assert(trip.includes('href="/expenses/?trip='+slug+'"'));}
});

test("deployment output contains public assets only", async () => {
  for (const file of ["index.html", "404.html", "offline.html", "robots.txt", "sw.js", "iceland/index.html", "assets/base.css", "assets/home.css", "assets/trip.css", "assets/site.js", "assets/trip.js", "assets/manifest.webmanifest", "assets/og-home.png", "assets/og-iceland.png", "assets/favicon.png"]) {
    await readFile(new URL(`dist/${file}`, root));
  }
  await assert.rejects(readFile(new URL("dist/PROJECT_STATE.md", root)));
  await assert.rejects(readFile(new URL("dist/data/trips/iceland.json", root)));
  await assert.rejects(readFile(new URL("dist/tests/site.test.mjs", root)));
});
