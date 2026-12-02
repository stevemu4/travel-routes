import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {JSDOM} from 'jsdom';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8'),tick=()=>new Promise(r=>setTimeout(r,20));
test('question UI displays original UK needs, submits answer separately and shows the preserved context in the framework',async()=>{
 const dom=new JSDOM(await read('dist/create/index.html'),{url:'https://travel.test/create/?id=j-test',runScripts:'outside-only'}),w=dom.window;
 try{
  const original='去英国玩七天，伦敦和爱丁堡，喜欢博物馆';let state={id:'j-test',revision:2,owned:true,visibility:'private',stage:'questions',brief:{prompt:original,dayCount:7,start:'2027-02-10'},outline:{questions:['可以伦敦进、爱丁堡出吗？','有必去景点吗？']},days:[]};const sent=[];
  w.AbortSignal=AbortSignal;w.fetch=async(url,o)=>{if(url.endsWith('/me'))return Response.json({user:{id:'owner'}});if(url.endsWith('/status'))return Response.json({available:true});if(o.method==='POST'){const body=JSON.parse(o.body);sent.push(body);state={...state,revision:4,stage:'outline',brief:{...state.brief,followUps:[{questions:state.outline.questions,answer:body.answer}]},outline:{title:'英国七日',days:[{city:'伦敦',theme:'博物馆',stayArea:'市中心'}],questions:[],assumptions:[]}};}return Response.json(state);};
  w.eval(await read('assets/journey-studio.js'));await tick();const $=s=>w.document.querySelector(s);
  assert.match($('.brief-context').textContent,/去英国玩七天/);assert.equal($('#more-prompt').value,'');assert.equal(w.document.querySelectorAll('.clarification-questions li').length,2);
  $('[data-outline]').click();await tick();assert.equal(sent.length,0);
  $('#more-prompt').value='第二个没有 其他ok';$('[data-outline]').click();await tick();
  assert.equal(sent[0].answer,'第二个没有 其他ok');assert.equal(sent[0].prompt,undefined);assert.match($('.brief-context').textContent,/去英国玩七天/);assert.match($('.brief-context').textContent,/第二个没有 其他ok/);assert.equal($('#outline-title').value,'英国七日');
 }finally{w.close();}
});
test('the brief infers a single explicit duration, respects manual edits and keeps examples out of a filled draft',async()=>{
 const dom=new JSDOM(await read('templates/journey-studio.html'),{url:'https://travel.test/create/',runScripts:'outside-only'});
 const w=dom.window;
 try{
  w.AbortSignal=AbortSignal;
  w.fetch=async url=>Response.json(url.endsWith('/me')?{user:{id:'traveler'}}:{available:true});
  w.eval(await read('assets/journey-studio.js'));await tick();
  const prompt=w.document.querySelector('#brief-prompt'),days=w.document.querySelector('#brief-days');
  const input=(field,value)=>{field.value=value;field.dispatchEvent(new w.Event('input',{bubbles:true}));};
  input(prompt,'京都七天，想看庭院');assert.equal(days.value,'7');
  assert.equal(w.document.querySelector('.examples').hidden,true);
  input(prompt,'5 到 7 天，或留两天休息');assert.equal(days.value,'5');
  input(days,'8');input(prompt,'京都三日游');assert.equal(days.value,'8');
  assert.equal(JSON.parse(w.localStorage.getItem('travel-ai-brief:traveler')).manualDays,true);
 }finally{w.close();}
});
