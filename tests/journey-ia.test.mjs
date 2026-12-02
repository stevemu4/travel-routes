import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('shared navigation preserves route context and emergency hash without duplicating kit content',async()=>{
 for(const [path,section] of [['iceland/','trip'],['brussels/','trip'],['kit/?trip=brussels#emergency','emergency'],['expenses/?trip=brussels','ledger'],['memos/?trip=brussels','memos'],['plan/','ledger']]){
  const dom=new JSDOM(await read('dist/'+path.split('?')[0]+'index.html'),{url:'https://travel.test/'+path,runScripts:'outside-only'});
  const w=dom.window;w.eval(await read('assets/journey-nav.js'));
  assert.equal(w.document.querySelectorAll('#journey-nav a').length,5);
  assert.equal(w.document.querySelector('#journey-nav [aria-current]').dataset.section,section);
  if(path.includes('brussels'))assert.match(w.document.querySelector('[data-section=trip]').href,/\/brussels\//);
  if(section==='emergency'){w.location.hash='#checklist';w.dispatchEvent(new w.HashChangeEvent('hashchange'));assert.equal(w.document.querySelector('#journey-nav [aria-current]').dataset.section,'checklist');}
  dom.window.close();
 }
});
test('each journey has a session guard and no offline download entry',async()=>{
 for(const slug of ['iceland','brussels','paris']){const html=await read('dist/'+slug+'/index.html');assert.match(html,/session-gate/);assert.doesNotMatch(html,/id="save-offline"/);}
});
