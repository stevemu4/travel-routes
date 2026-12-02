import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM,VirtualConsole} from 'jsdom';
const source=await readFile(new URL('../assets/session-gate.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture(){
 const dom=new JSDOM('<!doctype html><html data-session-pending><body><a id="guide" href="/faroe/guide/">攻略</a><a id="anchor" href="#day">日期</a><a id="external" href="https://example.com/">来源</a><a id="newtab" target="_blank" href="/iceland/">冰岛</a><a id="download" download href="/faroe/guide/">下载</a><a id="file" href="/assets/favicon.png">图片</a><a id="api" href="/api/cloud/routes">API</a></body></html>',{url:'https://travel.example/faroe/',runScripts:'outside-only',virtualConsole:new VirtualConsole()});
 const w=dom.window;let resolve;w.fetch=()=>new Promise(r=>resolve=r);w.AbortSignal=AbortSignal;w.setInterval=()=>0;
 const timeouts=new Map();let next=0;w.setTimeout=(fn)=>{timeouts.set(++next,fn);return next;};w.clearTimeout=id=>timeouts.delete(id);
 w.eval(source);await tick();
 return {dom,w,timeouts,ready:async()=>{resolve({ok:true,status:200,json:async()=>({user:{id:'test',name:'Test'},access:{allowed:true}})});await tick();},click:async(id,extra={})=>{w.document.getElementById(id).dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true,button:0,...extra}));await tick();},notice:()=>w.document.querySelector('.travel-navigation-feedback')};
}
test('access-check feedback remains until verification and does not expose page content',async()=>{
 const f=await fixture();try{assert(f.w.document.documentElement.hasAttribute('data-session-pending'));assert.equal(f.notice().hidden,false);assert.match(f.notice().textContent,/正在打开法罗群岛行程/);f.w.dispatchEvent(new f.w.PageTransitionEvent('pageshow'));assert.equal(f.notice().hidden,false);await f.ready();assert(!f.w.document.documentElement.hasAttribute('data-session-pending'));assert(f.notice().hidden);}finally{f.dom.window.close();}
});
test('normal navigation shows a named status; Back and timeout clear it',async()=>{
 const f=await fixture();try{await f.ready();await f.click('guide');assert.equal(f.notice().hidden,false);assert.equal(f.notice().textContent,'正在打开完整攻略…');assert.equal(f.notice().getAttribute('role'),'status');f.w.dispatchEvent(new f.w.PageTransitionEvent('pageshow',{persisted:true}));assert(f.notice().hidden);await f.click('guide');for(const fn of f.timeouts.values())fn();assert(f.notice().hidden);}finally{f.dom.window.close();}
});
test('anchors, external/new-tab/download links, modifiers and cancelled clicks do not show feedback',async()=>{
 const f=await fixture();try{await f.ready();for(const id of ['anchor','external','newtab','download','file','api']){await f.click(id);assert(f.notice().hidden,id);}for(const modifier of ['ctrlKey','metaKey','shiftKey','altKey']){await f.click('guide',{[modifier]:true});assert(f.notice().hidden,modifier);}f.w.document.addEventListener('click',e=>e.preventDefault(),{once:true});await f.click('guide');assert(f.notice().hidden);}finally{f.dom.window.close();}
});
