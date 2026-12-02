import {authorizedRoutes} from './authorized-routes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8'),wait=(ms=10)=>new Promise(r=>setTimeout(r,ms));
async function open(url,{online=false}={}){
  const dom=new JSDOM(await read('dist/kit/index.html'),{url,runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
  Object.defineProperty(w.navigator,'onLine',{get:()=>online,configurable:true});w.HTMLElement.prototype.scrollIntoView=function(){};w.confirm=()=>true;
  w.fetch=async()=>{throw new TypeError('offline');};
  for(const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  w.TRAVEL_KIT_ROUTES=authorizedRoutes();
  for(const file of ['kit-core','kit-sync','kit'])w.eval(await read(`assets/${file}.js`));
  await wait(20);
  const $=s=>w.document.querySelector(s),$$=s=>[...w.document.querySelectorAll(s)];
  const submit=(form,values)=>{for(const [name,value] of Object.entries(values))$(form).elements[name].value=value;$(form).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));};
  return {dom,w,$,$$,submit};
}
test('after route authorization, local kit drafts work offline: checklist, stay notes, contacts and the emergency card',async()=>{
  const {dom,w,$,$$,submit}=await open('https://travel.test/kit/?trip=iceland&stop=stop-f061786e32c40843#pack');
  try{
    assert.equal($('#kit-title').textContent,'冰岛七天自驾路线');assert.equal($('#kit-back').getAttribute('href'),'/iceland/');
    assert.equal($('#tab-pack').hidden,false);assert.equal($('#form-pack').elements.stopKey.value,'stop-f061786e32c40843','arriving from a stay pre-selects it');
    assert.match($('#kit-status').textContent,/保存在此设备/);
    submit('#form-pack',{title:'入住方式',body:'自助入住，<script>alert(1)</script> 3 号楼'});
    assert.equal($$('#list-pack li').length,1);assert.match($('#list-pack').innerHTML,/&lt;script&gt;/);assert.match($('#list-pack h2').textContent,/10\/4 · The Fox Hostel/);

    $('[data-tab="checklist"]').click();assert.equal($('#tab-checklist').hidden,false);assert.equal(w.location.hash,'#checklist');
    $('[data-seed]').click();
    const total=w.TRAVEL_KIT_ROUTES[0].prep.length;assert.equal($$('#list-checklist .kit-item').length,total);assert.equal($('#count-checklist').textContent,String(total));
    submit('#form-checklist',{text:'带无人机电池',kind:'item',owner:'顾昱潇',due:''});
    assert.equal($$('#list-checklist .kit-item').length,total+1);
    const box=$$('#list-checklist input[type=checkbox]')[0];box.checked=true;box.dispatchEvent(new w.Event('change',{bubbles:true}));
    assert.equal($$('#list-checklist .kit-item').length,total,'done items leave the default "未完成" view');
    $('[data-filter="all"]').click();assert.equal($$('#list-checklist .kit-item.is-done').length,1);
    assert.match($('#list-checklist').textContent,/已过期|截止/);

    $('[data-tab="emergency"]').click();
    assert(w.document.querySelector('#list-emergency a[href="tel:112"]'));
    submit('#form-contacts',{label:'保险 24 小时热线',value:'+86 400 123 4567'});
    assert.equal(w.document.querySelector('#list-contacts a').getAttribute('href'),'tel:+864001234567');
    $('#list-contacts [data-delete]').click();assert.equal($$('#list-contacts a').length,1,'delete waits for inline confirmation');
    $('[data-delete-cancel]').click();assert.equal($$('#list-contacts a').length,1);assert.equal($('.kit-delete-confirm'),null);
    $('#list-contacts [data-delete]').click();$('[data-confirm-delete]').click();assert.equal($$('#list-contacts a').length,0);

    const saved=JSON.parse(w.localStorage.getItem('travel-kit:v2:iceland:guest:personal')).kit;
    assert.equal(saved.pack.length,1);assert.equal(saved.checklist.length,total+1);assert.equal(saved.contacts[0].deleted,true);
    await open('https://travel.test/kit/?trip=missing').then(other=>{assert.equal(other.$('#kit-title').textContent,'冰岛七天自驾路线');other.dom.window.close();});
  }finally{dom.window.close();}
});

test('the open checklist offers an immediate undo with reduced motion and retains subsequently edited rows',async()=>{
 const {dom,w,$,submit}=await open('https://travel.test/kit/?trip=iceland');
 try{
  let undo;w.TravelMotion={animateNumber:(node,n,format)=>node.textContent=format(n),flipList:(nodes,fn)=>fn(),patchMarkup:(el,html)=>el.innerHTML=html,prefersReducedMotion:()=>true,showUndoToast:(_,fn)=>{undo=fn;},completed:()=>{}};
  submit('#form-checklist',{text:'带充电线'});const toggle=()=>{const box=$('[data-check]');box.checked=true;box.dispatchEvent(new w.Event('change',{bubbles:true}));};
  toggle();assert.equal($('[data-check]'),null);assert.match($('#list-checklist').textContent,/全部完成/);undo();assert($('[data-check]'));
  toggle();const item=w.travelKitStore.live('checklist')[0];w.travelKitStore.upsert('checklist',{...item,text:'同行人已更新'});undo();
  assert.equal(w.travelKitStore.live('checklist')[0].done,true);
 }finally{dom.window.close();}
});
