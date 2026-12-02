import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setTimeout(resolve,15));
function calendarPlatform(w){
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
}
test('calendar preserves ISO form data, leap days, keyboard navigation and cancellation',async()=>{
 const dom=new JSDOM('<form><label for="start">出发日期</label><input id="start" name="start" type="date" value="2028-01-31"></form>',{url:'https://travel.test',runScripts:'outside-only'}),w=dom.window;
 try{
  calendarPlatform(w);w.eval(await read('assets/date-picker.js'));
  const $=s=>w.document.querySelector(s),input=$('#start');let edits=0;input.addEventListener('input',()=>edits++);
  $('.date-trigger').click();$('[data-month="1"]').click();$('[data-date="2028-02-29"]').click();
  assert.equal(new w.FormData($('form')).get('start'),'2028-02-29');assert.equal(edits,1);assert.equal(w.document.activeElement,$('.date-trigger'));
  $('.date-trigger').click();$('[data-date="2028-02-29"]').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(w.document.activeElement.dataset.date,'2028-03-01');w.document.activeElement.click();assert.equal(input.value,'2028-03-01');
  $('.date-trigger').click();$('[data-month="1"]').click();$('[data-calendar-close]').click();assert.equal(input.value,'2028-03-01');
  $('.date-trigger').click();$('[data-calendar-clear]').click();assert.equal(input.value,'');assert.equal(input.checkValidity(),true);
  input.value='2027-02-29';input.dispatchEvent(new w.Event('input'));assert.equal(input.checkValidity(),false);
  input.value='2028-02-29';input.dispatchEvent(new w.Event('change'));assert.equal(input.checkValidity(),true);
  $('form').insertAdjacentHTML('beforeend','<label>结束日期<input name="end" type="date" required min="2028-02-29" max="2028-03-03"></label>');await tick();
  const end=$('[name=end]');assert.equal(end.type,'text');assert.equal(end.required,true);assert.equal(end.checkValidity(),false);
  end.value='2028-02-28';end.dispatchEvent(new w.Event('change'));assert.equal(end.checkValidity(),false);
  end.value='2028-03-01';end.dispatchEvent(new w.Event('change'));assert.equal(end.checkValidity(),true);
 }finally{w.close();}
});
test('calendar selection saves the creation draft without requesting AI generation',async()=>{
 const dom=new JSDOM(await read('dist/create/index.html'),{url:'https://travel.test/create/',runScripts:'outside-only'}),w=dom.window;
 try{
  calendarPlatform(w);w.AbortSignal=AbortSignal;const calls=[];
  w.fetch=async url=>{calls.push(url);return Response.json(url.endsWith('/me')?{user:{id:'owner',role:'admin'}}:{available:true});};
  w.eval(await read('assets/date-picker.js'));w.eval(await read('assets/journey-studio.js'));await tick();
  const $=s=>w.document.querySelector(s);$('#brief-start').value='2027-02-10';$('.date-trigger').click();$('[data-date="2027-02-11"]').click();
  assert.equal(JSON.parse(w.localStorage.getItem('travel-ai-brief:owner')).start,'2027-02-11');assert.equal($('#brief-start').value,'2027-02-11');
  assert.deepEqual(calls,['/api/cloud/me','/api/cloud/journeys/status']);
 }finally{w.close();}
});
test('public catalogue merges both sources and removes private routes during refresh failures',async()=>{
 const dom=new JSDOM(await read('dist/index.html'),{url:'https://travel.test/',runScripts:'outside-only'}),w=dom.window;
 try{
  const route={slug:'public',title:'公开旧路线',visibility:'public',canManage:true,year:2027,days:[{d:'2/10',s:[]}],dateRange:'2027/2/10'};
  const state={routes:[route,{...route,slug:'private',title:'私人路线',visibility:'private'},{...route,slug:'archived',archived:true}],canEdit:true};
  w.TravelCatalog={load:async()=>{throw new Error('暂时离线');},href:t=>'/'+t.slug+'/'};w.travelCatalogReady=Promise.resolve(state);
  w.travelPublicJourneys={items:[{id:'ai-public',title:'公开新路线',start:'2027-02-11',dayCount:2}]};
  w.eval(await read('assets/route-catalog.js'));await tick();
  const $=s=>w.document.querySelector(s);assert.equal($('.destination-grid').children.length,2);assert.equal($('#route-count').textContent,'2 段行程');
  assert.doesNotMatch($('.destination-grid').textContent,/私人路线|站内行程/);
  w.dispatchEvent(new w.Event('travel-visibility-changed'));await tick();assert.equal($('.destination-grid').children.length,1);assert.match($('.destination-grid').textContent,/公开新路线/);assert.doesNotMatch($('.destination-grid').textContent,/公开旧路线/);
 }finally{w.close();}
});
test('my journeys uses one library while retaining management links and accurate private labels',async()=>{
 const dom=new JSDOM(await read('dist/journeys/index.html'),{url:'https://travel.test/journeys/',runScripts:'outside-only'}),w=dom.window;
 try{
  w.AbortSignal=AbortSignal;
  w.fetch=async url=>Response.json(url.endsWith('/me')?{user:{id:'owner',role:'admin'}}:url.includes('routes?')?{routes:[{slug:'managed',dynamic:true,title:'可管理的私人行程',visibility:'private',days:[{}],dateRange:'2027/2/10'}]}:url.endsWith('/journeys')?{journeys:[{id:'personal',title:'自己的行程',stage:'saved',visibility:'private',dayCount:3}]}:{available:true});
  w.eval(await read('assets/journey-studio.js'));await tick();
  const $=s=>w.document.querySelector(s);assert.equal(w.document.querySelectorAll('.library-grid').length,1);assert.equal(w.document.querySelectorAll('.journey-card').length,2);
  assert.match($('[href="/trip/?trip=managed"]').closest('article').textContent,/创建者与管理者可见/);assert.equal($('[data-route-visibility]').dataset.routeVisibility,'managed');
  assert.match($('[href="/journey/?id=personal"]').closest('article').textContent,/仅自己可见/);assert.doesNotMatch($('#studio').textContent,/站内行程/);
 }finally{w.close();}
});

test('bounded date picker opens on an eligible date, keeps keyboard focus and avoids rebuilding the month for arrows',async()=>{
 const dom=new JSDOM('<form><label>结束日期<input id="end" type="date" value="2027-01-01" min="2028-02-28" max="2028-03-03" required></label></form>',{url:'https://travel.test',runScripts:'outside-only'}),w=dom.window;
 try{
  calendarPlatform(w);w.eval(await read('assets/date-picker.js'));const $=s=>w.document.querySelector(s);
  $('.date-trigger').click();assert.equal(w.document.activeElement.dataset.date,'2028-02-28');assert($('[data-calendar-clear]').hidden);assert($('[data-month="-1"]').disabled);
  const key=name=>w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));
  const day=$('[data-date="2028-02-29"]');key('ArrowLeft');assert.equal(w.document.activeElement.dataset.date,'2028-02-28');
  key('ArrowRight');assert.equal(w.document.activeElement,day);
  key('ArrowDown');assert.equal(w.document.activeElement.dataset.date,'2028-03-03');assert($('[data-month="1"]').disabled);
  w.document.activeElement.click();const end=$('#end');end.value='20280229';end.dispatchEvent(new w.Event('input'));assert.equal(end.value,'2028-02-29');assert(end.checkValidity());
 }finally{w.close();}
});
