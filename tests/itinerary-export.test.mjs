import {authorizedRoutes} from './authorized-routes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import exporter from '../assets/itinerary-export.js';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
async function catalog(){return authorizedRoutes();}
function unzip(bytes){
  const data=Buffer.from(bytes),files={};let offset=0;
  while(data.readUInt32LE(offset)===0x04034b50){
    const length=data.readUInt32LE(offset+18),nameLength=data.readUInt16LE(offset+26),extraLength=data.readUInt16LE(offset+28),start=offset+30+nameLength+extraLength;
    assert.equal(data.readUInt16LE(offset+8),0,'standard uncompressed ZIP entry');
    files[data.subarray(offset+30,offset+30+nameLength).toString()]=data.subarray(start,start+length).toString();offset=start+length;
  }
  assert.equal(data.readUInt32LE(offset),0x02014b50);assert.equal(data.readUInt32LE(data.length-22),0x06054b50);
  return files;
}
test('combined itinerary keeps chronological days, repeated visits and the latest Belgium return hotel',async()=>{
  const routes=(await catalog()).filter(r=>['iceland','brussels'].includes(r.slug)),m=exporter.model([...routes].reverse());
  assert.equal(m.overview.length,10);assert.equal(m.details.length,55);
  assert.equal(m.start,'2026-10-02');assert.equal(m.end,'2026-10-11');
  const belgium=m.overview[8];assert.match(belgium[4],/Brugge[\s\S]*Gent-Sint-Pieters/);assert.equal(belgium[6],'Courtyard Brussels EU');
  assert.equal(m.overview[0][1],Date.UTC(2026,9,2)/86400000+25569);
  assert.equal(exporter.model([routes[1]]).overview.length,3);
  assert.throws(()=>exporter.model([]),/至少选择/);
});
test('Excel package has valid XML, typed dates, literal text, print headers and no private properties',()=>{
  const trip={slug:'test',title:'测试',year:2026,travelMode:'walking',secret:'PRIVATE_SENTINEL',days:[{d:'10/10',t:'城镇',s:[{n:'=HYPERLINK("bad") & <景点>',x:'保留中文\n下一行\u0000',password:'PRIVATE_SENTINEL',bed:true}]}]};
  const result=exporter.create([trip]),files=unzip(result.bytes);
  assert.equal(Object.keys(files).length,7);
  for(const body of Object.values(files)){
    const dom=new JSDOM(body,{contentType:'application/xml'});assert.equal(dom.window.document.querySelector('parsererror'),null);dom.window.close();
    assert(!body.includes('PRIVATE_SENTINEL'));assert(!body.includes('<f>'));
  }
  const s=new JSDOM(files['xl/worksheets/sheet1.xml'],{contentType:'application/xml'}),doc=s.window.document;
  assert.equal(doc.querySelector('c[r="B5"]').getAttribute('t'),null);
  assert.match(doc.querySelector('c[r="E5"] t').textContent,/=HYPERLINK\("bad"\) & <景点>/);
  assert.equal(doc.querySelector('pane').getAttribute('ySplit'),'4');
  assert.equal(doc.querySelector('pageSetup').getAttribute('fitToHeight'),'0');s.window.close();
  assert.match(files['xl/workbook.xml'],/_xlnm.Print_Titles/);
});
test('share dialog defaults to current route, handles empty selection and downloads selected routes only after fresh authorization',async()=>{
  const dom=new JSDOM(await read('dist/brussels/index.html'),{url:'https://travel.test/brussels/',runScripts:'outside-only'}),w=dom.window;
  try{
    for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
    w.TRAVEL_EXPORT_ROUTES=await catalog();w.TravelItineraryExport=exporter;w.Blob=Blob;
    const dialog=w.document.querySelector('#trip-share');dialog.showModal=()=>dialog.setAttribute('open','');dialog.close=()=>dialog.removeAttribute('open');
    let blob,filename;w.URL.createObjectURL=value=>{blob=value;return 'blob:test';};w.URL.revokeObjectURL=()=>{};
    w.HTMLAnchorElement.prototype.click=function(){filename=this.download;};w.setTimeout=()=>0;
    w.TravelRoutes={load:async(slug,options)=>{assert.equal(options.required,true);return w.TRAVEL_EXPORT_ROUTES.find(r=>r.slug===slug);},apply:(trip,state)=>state};
    w.eval(await read('assets/trip-export.js'));
    w.document.querySelector('#sharebtn').click();assert(dialog.open);
    const boxes=[...w.document.querySelectorAll('#trip-export-routes input')];assert.deepEqual(boxes.filter(b=>b.checked).map(b=>b.value),['brussels']);
    const button=w.document.querySelector('#trip-export-download');button.click();await new Promise(r=>setTimeout(r,0));assert.equal(blob.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');assert.match(filename,/2026-10-09-2026-10-11\.xlsx$/);
    assert.match(unzip(new Uint8Array(await blob.arrayBuffer()))['xl/worksheets/sheet1.xml'],/Brugge/);
    boxes.forEach(b=>b.checked=false);boxes[0].dispatchEvent(new w.Event('change',{bubbles:true}));assert(button.disabled);
    boxes.forEach(b=>b.checked=true);boxes[0].dispatchEvent(new w.Event('change',{bubbles:true}));button.click();await new Promise(r=>setTimeout(r,0));assert.match(filename,/2026-10-02-2027-06-13/);
  }finally{w.close();}
});
test('export catalog keeps only route fields and is not included in an offline pack',async()=>{
  const worker=await read('dist/sw.js');for(const asset of ['itinerary-data.js','itinerary-export.js','trip-export.js','trip-export.css'])assert(!worker.includes('/assets/'+asset));
  const w={};Function('window',await read('dist/assets/itinerary-data.js'))(w);assert.deepEqual(w.TRAVEL_EXPORT_ROUTES,[],'no route may be extracted from a shared asset');
});


test('online Excel export refreshes every selected itinerary so saved edits replace the built-in catalog',async()=>{
 const dom=new JSDOM(await read('dist/iceland/index.html'),{url:'https://travel.test/iceland/',runScripts:'outside-only'}),w=dom.window;
 try{
  for(const s of w.document.querySelectorAll('script:not([src])'))w.eval(s.textContent);
  w.TRAVEL_EXPORT_ROUTES=await catalog();w.TravelItineraryExport=exporter;w.Blob=Blob;w.setTimeout=()=>0;
  let blob,loads=0;w.URL.createObjectURL=v=>{blob=v;return 'blob:test';};w.HTMLAnchorElement.prototype.click=function(){};
  w.TravelRoutes={load:async slug=>{loads++;const route=w.TRAVEL_EXPORT_ROUTES.find(t=>t.slug===slug),days=JSON.parse(JSON.stringify(route.days));days[0].s[1].n='Saved hotel';days[0].s[1].address='Saved street';return {days};},apply:(trip,state)=>({...trip,days:state.days})};
  w.eval(await read('assets/trip-export.js'));w.document.querySelector('#trip-export-download').click();await new Promise(r=>setTimeout(r,10));
  assert.equal(loads,1);const files=unzip(new Uint8Array(await blob.arrayBuffer()));assert.match(files['xl/worksheets/sheet1.xml'],/Saved hotel/);assert.match(files['xl/worksheets/sheet2.xml'],/Saved street/);
 }finally{w.close();}
});

test('closing a pending export or losing access suppresses the download; a blocked clipboard offers the selected link',async()=>{
 const dom=new JSDOM(await read('templates/trip.html'),{url:'https://travel.test/brussels/#day=2',runScripts:'outside-only'}),w=dom.window;
 try{
  w.TRIP=(await catalog()).find(t=>t.slug==='brussels');w.TRAVEL_EXPORT_ROUTES=[w.TRIP];
  w.TravelItineraryExport=exporter;let resolve,downloads=0;
  w.TravelRoutes={load:()=>new Promise(ready=>{resolve=ready;}),apply:(trip,state)=>({...trip,...state})};
  w.URL.createObjectURL=()=>{downloads++;return 'blob:export';};w.setTimeout=()=>0;
  const $=id=>w.document.getElementById(id),dialog=$('trip-share');
  dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new w.Event('close'));};
  w.eval(await read('assets/trip-export.js'));$('sharebtn').click();
  assert.equal($('trip-export-options').hidden,true);
  $('trip-export-download').click();assert.match($('trip-export-download').textContent,/正在生成/);
  dialog.close();$('sharebtn').click();resolve(w.TRIP);await new Promise(r=>setTimeout(r,0));assert.equal(downloads,0);
  $('trip-export-download').click();resolve({denied:true,online:false});await new Promise(r=>setTimeout(r,0));assert.equal(downloads,0);assert.match($('trip-export-status').textContent,/验证行程权限/);
  $('share-link').click();await new Promise(r=>setTimeout(r,0));
  const field=$('trip-share-url');assert.equal(field.hidden,false);assert.equal(field.value,w.location.href);assert.equal(field.selectionEnd,field.value.length);
 }finally{w.close();}
});

test('the first share click can open, close and reopen while route authorization is pending, then export in place',async()=>{
 const dom=new JSDOM(await read('templates/trip.html'),{url:'https://travel.test/trip/?trip=brussels',runScripts:'outside-only'}),w=dom.window;
 try{
  const $=id=>w.document.getElementById(id),dialog=$('trip-share'),opener=$('sharebtn'),route=(await catalog()).find(t=>t.slug==='brussels');
  let ready,downloads=0,loads=0;
  w.TRIP=null;w.TRAVEL_DYNAMIC_ROUTE=true;w.TravelItineraryExport=exporter;
  w.travelRouteReady=new Promise(resolve=>{ready=resolve;});
  w.TravelRoutes={state:()=>({online:true}),load:async()=>{loads++;return route;},apply:(trip,state)=>state};
  dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new w.Event('close'));};
  w.URL.createObjectURL=()=>{downloads++;return 'blob:export';};w.HTMLAnchorElement.prototype.click=()=>{};w.setTimeout=()=>0;
  assert.equal(opener.disabled,true);
  w.eval(await read('assets/trip-export.js'));assert.equal(opener.disabled,false);
  opener.click();assert.equal(dialog.open,true);assert.match($('trip-share-loading').textContent,/正在读取/);
  assert.equal($('trip-share-content').hidden,true);assert.equal($('share-link').disabled,true);assert.equal($('trip-export-download').disabled,true);
  $('trip-export-download').click();assert.equal(loads,0);assert.equal(downloads,0);
  dialog.close();assert.equal(dialog.open,false);opener.click();assert.equal(dialog.open,true);
  w.TRIP=route;w.TRAVEL_EXPORT_ROUTES=[route];ready();await Promise.resolve();await Promise.resolve();
  assert.equal(dialog.open,true);assert.equal($('trip-share-loading').hidden,true);assert.equal($('trip-share-content').hidden,false);assert.equal($('share-link').disabled,false);
  $('trip-export-download').click();await new Promise(r=>setTimeout(r,0));assert.equal(loads,1);assert.equal(downloads,1);
 }finally{w.close();}
});

test('denied, failed and obsolete startup never insert route data or authorize a share',async()=>{
 for(const failure of ['denied','rejected','account-change']){
  const dom=new JSDOM(await read('templates/trip.html'),{url:'https://travel.test/trip/',runScripts:'outside-only'}),w=dom.window;
  try{
   const $=id=>w.document.getElementById(id),dialog=$('trip-share');
   let resolve,reject,exports=0;
   w.travelRouteReady=new Promise((ok,no)=>{resolve=ok;reject=no;});
   w.TRIP={title:'PRIVATE-NAME',slug:'private-route',days:[]};w.TRAVEL_EXPORT_ROUTES=[w.TRIP];
   w.TravelRoutes={state:()=>({online:failure!=='denied',denied:failure==='denied'}),load:()=>{exports++;}};w.TravelItineraryExport=exporter;
   dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new w.Event('close'));};
   w.eval(await read('assets/trip-export.js'));$('sharebtn').click();
   if(failure==='account-change')w.dispatchEvent(new w.Event('travel-account-switched'));
   if(failure==='rejected')reject(new Error('private upstream text'));else resolve();
   await Promise.resolve();await Promise.resolve();await Promise.resolve();
   assert.equal($('trip-share-retry').hidden,false);assert.match($('trip-share-loading').textContent,/暂时无法读取/);
   assert.equal($('trip-share-content').hidden,true);assert.equal($('share-link').disabled,true);assert.equal($('trip-export-download').disabled,true);
   assert.equal($('trip-export-routes').querySelectorAll('input').length,0);assert.doesNotMatch(dialog.textContent,/PRIVATE-NAME|private upstream/);
   $('trip-export-download').click();assert.equal(exports,0);
  }finally{w.close();}
 }
});
