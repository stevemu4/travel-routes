import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {publicRoute} from '../server/public-routes.mjs';
import {renderGuide} from '../scripts/build-guide.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('Faroe itinerary preserves dates, weather flexibility and realistic unbooked locations',async()=>{
 const route=publicRoute('faroe');assert.equal(route.year,2027);assert.equal(route.days.length,9);
 assert.match(route.days[4].t,/007/);assert(route.days[4].s.some(s=>s.n.includes('James Bond')));
 assert.match(route.days[5].s[0].x,/优先补/);assert(route.days[5].s.filter(s=>s.ll).every(s=>s.pri==='opt'));
 assert(route.days.flatMap(d=>d.s).filter(s=>s.bed).every(s=>s.ll===null));
 assert.match(route.days.at(-1).s[0].x,/13日不安排丹麦/);
 assert.equal(route.days.flatMap(d=>d.s).filter(s=>s.n.includes('James Bond')).length,1);
 const guide=await read('dist/faroe/guide/index.html');for(const text of ['5,168 DKK','2027','Louisiana','入境规则','7晚','2026年11月4日'])assert(guide.includes(text),text);
 assert.match(await read('dist/faroe/index.html'),/href="\/faroe\/guide\/"/);
});
test('Faroe scenic photos all resolve locally and carry original-source and license attribution',async()=>{
 const photos=JSON.parse(await read('data/faroe-photos.json'));assert.equal(photos.length,18);
 const route=publicRoute('faroe'),credit=await read('dist/assets/photo-credits.html');
 for(const p of photos){assert((await stat(new URL('../dist'+p.image,import.meta.url))).size>10000);assert(p.author);assert(/^CC BY|^CC0/.test(p.license));assert(p.source.startsWith('https://commons.wikimedia.org/wiki/File:'));assert(credit.includes(p.source.replaceAll('&','&amp;')));assert(route.days.flatMap(d=>d.s).some(s=>s.image===p.image));}
});
test('guide renderer escapes embedded instructions as content and rejects executable links',()=>{
 const result=renderGuide('# Heading\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))\n\n[good](https://example.com/)');assert(!result.body.includes('<script>'));assert(!result.body.includes('href="javascript:'));assert(result.body.includes('href="https://example.com/"'));
});

// Mobile labels must retain the full value and remain safely escaped.
test('responsive guide tables associate every value with its column without losing links',async()=>{
 const {JSDOM}=await import('jsdom');
 const {body,toc}=renderGuide('## 费用\n\n| 项目 | 合计 |\n|---|---|\n| **船票** | [票价](https://example.com/) |\n| <img src=x> | 984 DKK |');
 const document=new JSDOM(body).window.document;
 const cells=[...document.querySelectorAll('tbody td')];
 assert.deepEqual(cells.map(c=>c.querySelector('.cell-label').textContent),['项目','合计','项目','合计']);
 assert.deepEqual(cells.map(c=>c.querySelector('.cell-value').textContent),['船票','票价','<img src=x>','984 DKK']);
 assert(cells.every(c=>c.getAttribute('role')==='cell'&&c.querySelector('.cell-label').getAttribute('aria-hidden')==='true'));
 assert.equal(document.querySelector('tbody a').href,'https://example.com/');assert.equal(document.querySelector('img'),null);
 assert.equal(new JSDOM(toc).window.document.querySelector('a').hash,'#'+document.querySelector('h2').id);
});
