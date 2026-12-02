import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
async function guard(sw,timers={}){
  const code=await read('assets/cloud.js');
  const part=code.slice(code.indexOf('let workerUpdate='),code.indexOf('const status='));
  const context={navigator:{serviceWorker:sw},URL,Promise,setTimeout,clearTimeout,...timers};
  vm.createContext(context);vm.runInContext(part+';globalThis.ready=privateNetworkReady;',context);
  return context.ready;
}
test('fresh and already-private worker pages never wait for a stalled worker update',async()=>{
  for(const controller of [null,{scriptURL:'https://travel.test/sw.js?v=4'},{scriptURL:'https://travel.test/sw.js?v=5'}]){
    let registrations=0;const ready=await guard({controller,register:()=>{registrations++;return new Promise(()=>{});}});
    await Promise.race([ready(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Login waited for background caching')),100))]);
    assert.equal(registrations,1);
  }
});
test('old public-cache worker must upgrade before private API access; failure is retryable',async()=>{
  const listeners=new Set();let rejectUpdate;
  const sw={controller:{scriptURL:'https://travel.test/sw.js'},register:()=>new Promise((_,reject)=>{rejectUpdate=reject;}),addEventListener:(event,fn)=>listeners.add(fn),removeEventListener:(event,fn)=>listeners.delete(fn)};
  const ready=await guard(sw);let completed=false;const first=ready().then(()=>{completed=true;});
  await Promise.resolve();assert.equal(completed,false);
  sw.controller={scriptURL:'https://travel.test/sw.js?v=6'};for(const fn of listeners)fn();await first;assert.equal(listeners.size,0);
  sw.controller={scriptURL:'https://travel.test/sw.js'};
  const failed=ready();rejectUpdate(new Error('offline'));await assert.rejects(failed,/offline/);
  sw.register=async()=>{sw.controller=null;};await ready();assert.equal(listeners.size,0);
});
test('unknown worker migration has a bounded timeout without permitting unsafe API access',async()=>{
  let timeout;const sw={controller:{scriptURL:'https://travel.test/sw.js'},register:()=>new Promise(()=>{}),addEventListener(){},removeEventListener(){}};
  const ready=await guard(sw,{setTimeout:fn=>{timeout=fn;return 1;},clearTimeout(){}});
  const pending=ready();timeout();await assert.rejects(pending,/升级/);
});
