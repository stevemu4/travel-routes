import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const source = await readFile(new URL('../assets/map-tiles.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(request) {
  const dom = new JSDOM('<div id="map"></div>', {url:'https://travel.test/iceland/?private=value',runScripts:'outside-only'});
  const w = dom.window, layers = [], calls = [], created = [], revoked = [], timers = new Set();
  w.fetch = (url,options) => {calls.push({url,options});return request(url,options);};
  w.AbortController = AbortController;
  w.URL.createObjectURL = blob => {created.push(blob);return `blob:tile-${created.length}`;};
  w.URL.revokeObjectURL = url => revoked.push(url);
  w.setTimeout = fn => {timers.add(fn);return fn;};
  w.clearTimeout = fn => timers.delete(fn);
  const route = {kind:'route'}, active = new Set([route]);
  const map = {removeLayer(layer) {active.delete(layer);for (const tile of layer.tiles) layer.fire('tileunload',{tile});}};
  const L = {tileLayer(url,options) {
    const handlers = {};
    const layer = {url,options,tiles:[],on(type,fn){handlers[type]=fn;return this;},fire(type,event){handlers[type]?.(event);},
      getTileUrl(){return 'https://tile.openstreetmap.org/7/57/34.png';},addTo(){active.add(this);return this;},
      request(){let completed;const tile=this.createTile({x:57,y:34,z:7},(error) => {completed=error;if(error)this.fire('tileerror',{tile});});this.tiles.push(tile);return {tile,error:()=>completed};}};
    layers.push(layer);return layer;
  }};
  w.eval(source);
  const element=w.document.querySelector('#map');
  w.attachTravelBasemap(L,map,element);
  return {dom,w,map,element,layers,calls,created,revoked,timers,active,route,notice:element.querySelector('.basemap-status')};
}
const ok = () => ({ok:true,headers:new Headers({'Content-Type':'image/png'}),blob:async()=>new Blob(['png'])});

test('403 containing image bytes never becomes a displayed image and removes only the basemap',async()=>{
  const s=setup(async()=>new Response(new Blob(['valid error PNG']),{status:403,headers:{'Content-Type':'image/png'}}));
  const {tile,error}=s.layers[0].request();await flush();
  assert.match(error().message,/403/);
  assert.equal(s.created.length,0);assert.equal(tile.getAttribute('src'),null);
  assert.equal(s.notice.hidden,false);assert.equal(s.active.has(s.route),true);assert.equal(s.active.size,1);
  assert.equal(s.calls.length,1);assert.equal(s.timers.size,0);
  s.dom.window.close();
});

test('success uses origin-only identification, normal cache, and releases decoded image memory',async()=>{
  const s=setup(async()=>ok()), {tile,error}=s.layers[0].request();await flush();
  assert.equal(s.calls[0].options.referrerPolicy,'origin');assert.equal(s.calls[0].options.credentials,'omit');
  assert.equal(s.calls[0].options.cache,undefined);assert.equal(s.calls[0].options.headers,undefined);
  assert.equal(tile.src,'blob:tile-1');tile.onload();
  assert.equal(error(),null);assert.deepEqual(s.revoked,['blob:tile-1']);assert.equal(s.timers.size,0);assert.equal(s.notice.hidden,true);
  s.dom.window.close();
});

test('retry follows an explicit click and can recover without changing route overlays',async()=>{
  let healthy=false;const s=setup(async()=>healthy?ok():new Response('',{status:403}));
  s.layers[0].request();await flush();assert.equal(s.layers.length,1);
  healthy=true;s.notice.querySelector('button').click();assert.equal(s.layers.length,2);
  const {tile}=s.layers[1].request();await flush();tile.onload();
  assert.equal(s.notice.hidden,true);assert.equal(s.active.has(s.route),true);assert.equal(s.active.has(s.layers[1]),true);
  assert.equal(s.element.classList.contains('basemap-failed'),false);
  // A late event from the old layer cannot remove the recovered layer.
  s.layers[0].fire('tileerror',{});await flush();assert.equal(s.notice.hidden,true);
  s.dom.window.close();
});

test('network/CORS failures and non-image responses show the same usable fallback',async()=>{
  for(const request of [async()=>{throw new TypeError('Failed to fetch');},async()=>new Response('<html>error</html>',{headers:{'Content-Type':'text/html'}})]){
    const s=setup(request);s.layers[0].request();await flush();
    assert.equal(s.notice.hidden,false);assert.equal(s.created.length,0);assert.equal(s.active.has(s.route),true);s.dom.window.close();
  }
});

test('timeout aborts the request and unloaded requests cannot show stale errors or images',async()=>{
  const s=setup(()=>new Promise(()=>{}));s.layers[0].request();[...s.timers][0]();await flush();
  assert.equal(s.calls[0].options.signal.aborted,true);assert.equal(s.notice.hidden,false);s.dom.window.close();
  let resolve;const unloaded=setup(()=>new Promise(r=>{resolve=r;}));const {tile}=unloaded.layers[0].request();
  unloaded.layers[0].fire('tileunload',{tile});resolve(ok());await flush();
  assert.equal(unloaded.created.length,0);assert.equal(unloaded.notice.hidden,true);assert.equal(unloaded.calls[0].options.signal.aborted,true);
  assert.equal(unloaded.timers.size,0);unloaded.dom.window.close();
});
