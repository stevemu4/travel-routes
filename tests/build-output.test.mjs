import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access,mkdtemp,cp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {JSDOM} from 'jsdom';
const run=promisify(execFile),root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
const pages=['index.html','iceland/index.html','brussels/index.html','plan/index.html','expenses/index.html','expenses/demo/index.html','kit/index.html','admin/index.html'];

test('every local script and stylesheet is addressed by a content hash, consistently across pages',async()=>{
  const seen=new Map();
  for(const page of pages){
    const html=await read('dist/'+page);
    for(const [,url] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css)[^"]*)"/g)){
      if(url.includes('/vendor/'))continue;
      const [path,query]=url.split('?');
      assert.match(query||'',/^v=[0-9a-f]{10}$/,`${page}: ${url}`);
      if(seen.has(path))assert.equal(seen.get(path),query,`${path} must have one version everywhere`);seen.set(path,query);
    }
  }
  assert(seen.size>=20);
  // Imports inside scripts are stamped too, so a changed dependency can never be served stale from the cache-first worker.
  const cloud=await read('dist/assets/cloud.js'),bootstrap=await read('dist/assets/cloud-bootstrap.js');
  assert.match(cloud,/from '\.\/sync-merge\.js\?v=[0-9a-f]{10}'/);
  assert.equal(bootstrap.match(/cloud\.js\?(v=[0-9a-f]{10})/)[1],seen.get('/assets/cloud.js'));
  assert.doesNotMatch(await read('assets/cloud.js'),/sync-merge\.js\?v=/,'sources stay unstamped');
});

test('login build includes protected pages without an offline itinerary manifest',async()=>{
 const worker=await read('dist/sw.js');assert.doesNotMatch(worker,/const PACKS|const ROUTES/);
 for(const path of ['dist/login/index.html','dist/assets/session-gate.js','dist/assets/login.css'])await access(new URL(path,root));
 assert.match(await read('dist/kit/index.html'),/data-session-pending/);
});

test('public pages carry only allow-listed trip fields',async()=>{
  const allowedStop=new Set(['id','n','ll','x','bed','drive','stay','pri','close','category','placeId','placeName','image','imageAlt','credit','source']);
  for(const slug of ['iceland','brussels','paris']){
    const dom=new JSDOM(await read(`dist/${slug}/index.html`)),script=[...dom.window.document.querySelectorAll('script:not([src])')].find(s=>s.textContent.includes('window.TRIP'));
    const trip=JSON.parse(script.textContent.replace(/^\s*window\.TRIP = /,'').replace(/;\s*$/,''));
    assert(!('visibility' in trip));
    for(const day of trip.days)for(const stop of day.s)for(const key of Object.keys(stop))assert(allowedStop.has(key),`${slug}: ${key}`);
    assert(trip.emergency.some(item=>item.tel==='112'));
  }
  const kit=await read('dist/kit/index.html');
  assert.doesNotMatch(kit,/__KIT_ROUTES__/);assert.match(kit,/noindex,nofollow/);
  const routes=JSON.parse(kit.match(/window\.TRAVEL_KIT_ROUTES = (.*?);<\/script>/s)[1]);
  assert.deepEqual(routes,[],'shared kit shell must not embed an itinerary before authorization');
});

test('the build refuses a booking reference or any unknown field in public trip data',async()=>{
  const work=await mkdtemp(tmpdir()+'/travel-build-');
  try{
    for(const item of ['scripts','server','templates','assets','data','404.html','offline.html','robots.txt','package.json'])await cp(new URL(item,root),work+'/'+item,{recursive:true});
    const file=work+'/data/trips/iceland.json',trip=JSON.parse(await readFile(file,'utf8'));
    trip.days[1].s[5].confirmation='HM4JJC9H48';await writeFile(file,JSON.stringify(trip));
    await assert.rejects(run(process.execPath,['scripts/build.mjs'],{cwd:work}),/Unknown public stop field "confirmation"/);
    delete trip.days[1].s[5].confirmation;trip.days[1].s[5].stay=-5;await writeFile(file,JSON.stringify(trip));
    await assert.rejects(run(process.execPath,['scripts/build.mjs'],{cwd:work}),/Invalid stay minutes/);
  }finally{await rm(work,{recursive:true,force:true});}
});
