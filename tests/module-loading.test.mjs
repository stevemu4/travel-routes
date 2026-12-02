import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {checkLiveModules} from '../scripts/check-live-modules.mjs';

test('module verification catches an octet-stream dependency even when every response is 200',async()=>{
  const responses={
    '/plan/':['text/html','<script src="/assets/cloud-bootstrap.js?v=5"></script>'],
    '/expenses/':['text/html','<script src="/assets/cloud-bootstrap.js?v=5"></script>'],
    '/assets/cloud-bootstrap.js':['application/javascript',"import('/assets/cloud.js?v=10')"],
    '/assets/cloud.js':['application/javascript',"import {mergeRecords} from './sync-merge.js';"],
    '/assets/sync-merge.js':['application/octet-stream','export const mergeRecords=()=>[];'],
  };
  const request=async url=>{const [type,body]=responses[new URL(url).pathname];return new Response(body,{headers:{'content-type':type}});};
  await assert.rejects(checkLiveModules('https://travel.test',request),/Browser rejects script MIME application\/octet-stream/);
  responses['/assets/sync-merge.js'][0]='application/javascript';
  assert.equal((await checkLiveModules('https://travel.test',request)).length,3);
});

test('account bootstrap exposes retry on failure and does not overwrite a ready client',async()=>{
  const source=(await readFile(new URL('../assets/cloud-bootstrap.js',import.meta.url),'utf8')).replace(/import\('\/assets\/cloud\.js(?:\?v=[\w-]+)?'\)/,"loadClient()");
  for(const result of ['failure','timeout','ready']) {
    const status={textContent:'正在连接',setAttribute(){}},open={textContent:'登录 / 注册'};
    let timeout,ready,reloaded,resolveLoad,rejectLoad;
    const context={navigator:{},document:{getElementById:id=>id==='cloud-status'?status:open},window:{addEventListener:(name,fn)=>{ready=fn;}},setTimeout:fn=>{timeout=fn;return 1;},clearTimeout(){},URL,Date,location:{href:'https://travel.test/plan/?record=keep#expenses',replace:url=>{reloaded=url;}},loadClient:()=>new Promise((resolve,reject)=>{resolveLoad=resolve;rejectLoad=reject;})};
    vm.runInNewContext(source,context);
    if(result==='ready'){ready();status.textContent='已同步';timeout();resolveLoad();assert.equal(status.textContent,'已同步');}
    else {if(result==='failure'){rejectLoad(new Error('MIME'));await new Promise(r=>setTimeout(r,0));}else timeout();assert.match(status.textContent,/未能加载/);assert.equal(open.textContent,'重新加载账号');open.onclick();assert.equal(new URL(reloaded).searchParams.get('record'),'keep');assert.equal(new URL(reloaded).hash,'#expenses');}
  }
});
