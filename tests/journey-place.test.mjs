import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {placeLookup} from '../server/place-lookup.mjs';

test('studio browser script parses before a build is accepted',()=>{
  new Script(readFileSync(new URL('../assets/journey-studio.js',import.meta.url),'utf8'));
});

test('place choices come only from independently fetched Earth coordinates',async()=>{
  const data=new Map();let calls=0;
  const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
  const store={get:async k=>data.get(k),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error(),{code:'PRECONDITION_FAILED'});data.set(k,v);}};
  const claim=(latitude,longitude,globe='http://www.wikidata.org/entity/Q2')=>({mainsnak:{datavalue:{value:{latitude,longitude,globe}}}});
  const fetchImpl=async url=>{calls++;assert.equal(new URL(url).hostname,'www.wikidata.org');return Response.json(calls===1?{search:[{id:'Q1'},{id:'Q2'},{id:'Q3'}]}:{entities:{Q1:{labels:{zh:{value:'测试站'}},claims:{P625:[claim(35,135)]}},Q2:{claims:{P625:[claim(300,135)]}},Q3:{claims:{P625:[claim(35,135,'moon')]}}}});};
  const places=placeLookup({store,fail,now:()=>100000,fetchImpl});
  await assert.rejects(places.select('测试站','Q1'),{status:400});
  const result=await places.lookup('测试站');assert.equal(result.length,1);assert.equal(result[0].source,'https://www.wikidata.org/wiki/Q1');
  assert.equal((await places.select('测试站','Q1')).lat,35);
  await assert.rejects(places.select('测试站','Q999'),{status:400});
  await places.lookup('测试站');assert.equal(calls,2);
  await assert.rejects(places.lookup('其他地点'),{status:429});
});
