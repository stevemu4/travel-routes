import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {JSDOM} from 'jsdom';
import * as merge from '../assets/sync-merge.js';
const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
test('offline reload restores only a local account copy; reconnect verifies identity before upload',async()=>{
  for(const nextId of ['alpha','bravo']){
    const dom=new JSDOM(await read('dist/expenses/index.html'),{url:'https://travel.test/expenses/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
    try{
      let online=false,account='guest',current=[],synced=false;const writes=[],requests=[],accounts=new Map([['alpha',[{id:'local-trip',title:'未同步行程',snapshot:{dayStates:[]},history:[]}]]]);
      Object.defineProperty(w.navigator,'onLine',{get:()=>online});Object.defineProperty(w,'crypto',{value:webcrypto});w.AbortController=AbortController;w.structuredClone=structuredClone;w.testMerge=merge;
      w.localStorage.setItem('travel-last-local-account',JSON.stringify({id:'alpha',name:'Alpha',role:'admin'}));
      w.travelSyncBridge={getRecords:()=>structuredClone(current),getGuestRecords:()=>[],validRecords:()=>true,replaceRecords:r=>{current=structuredClone(r);},switchAccount:user=>{accounts.set(account,structuredClone(current));account=user?.id||'guest';current=structuredClone(accounts.get(account)||[]);}};
      w.fetch=async(path,opts={})=>{requests.push(path);if(!online)throw new Error('offline');if(path.endsWith('/me'))return Response.json({user:{id:nextId,name:nextId}});if(path.endsWith('/vault')){if(opts.method==='PUT'){const value=JSON.parse(opts.body);writes.push(value.vault.records);return Response.json({revision:1,vault:value.vault});}return Response.json({revision:0,vault:{schema:1,records:[]}});}throw new Error('Unexpected '+path);};
      const source=(await read('assets/cloud.js')).replace("import {mergeRecords,sameRecord} from './sync-merge.js';","const {mergeRecords,sameRecord}=window.testMerge;");
      await w.eval('(async()=>{'+source+'})()');
      assert.equal(account,'alpha');assert.equal(current[0].title,'未同步行程');assert.equal(requests.length,0);assert.equal(w.document.getElementById('account-admin').hidden,true);assert.match(w.document.getElementById('account-name').textContent,/本机副本/);
      current[0].title='断网时继续修改';w.dispatchEvent(new w.Event('travel-local-change'));assert.equal(writes.length,0);
      online=true;w.dispatchEvent(new w.Event('online'));
      for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,5));if(w.document.getElementById('cloud-status').textContent.startsWith('已同步')){synced=true;break;}}
      assert(synced);assert.equal(account,nextId);assert.equal(requests[0],'/api/cloud/me');
      if(nextId==='alpha'){assert.equal(writes.length,1);assert.equal(writes[0][0].title,'断网时继续修改');}
      else{assert.equal(writes.length,0);assert.equal(current.length,0);assert.equal(accounts.get('alpha')[0].title,'断网时继续修改');}
    }finally{dom.window.close();}
  }
});
