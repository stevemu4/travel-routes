import {createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
const names=e=>[...Object.values(e?.labels||{}).map(v=>v.value),...Object.values(e?.aliases||{}).flat().map(v=>v.value)].filter(Boolean);
const claims=(e,p)=>(e?.claims?.[p]||[]).filter(c=>c.rank!=='deprecated').map(c=>c.mainsnak?.datavalue?.value);
const countries=e=>claims(e,'P17').map(v=>v?.id).filter(Boolean);
function point(e){const p=claims(e,'P625').find(v=>v?.globe==='http://www.wikidata.org/entity/Q2');return p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180?{lat:p.latitude,lon:p.longitude}:null;}
function distance(a,b){const r=Math.PI/180,dlat=(a.lat-b.lat)*r,dlon=(a.lon-b.lon)*r;return 12742*Math.asin(Math.min(1,Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2)));}
function context(input){return typeof input==='string'?{name:input}:Object.fromEntries(['name','query','city','destination'].map(k=>[k,String(input[k]||'').trim()]));}
export function placeLookup({store,fail,now,fetchImpl=fetch}){
 const key=input=>'journey-place-cache/v5/'+digest(JSON.stringify(context(input)));
 async function get(params){const r=await fetchImpl('https://www.wikidata.org/w/api.php?'+new URLSearchParams({...params,format:'json'}),{headers:{'User-Agent':'TravelRoutes/1.0 (https://travel.auspex-ai.cn)'},redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)fail(502,'地点检索暂不可用，可稍后重试');const raw=await r.text();if(raw.length>6000000)fail(502,'地点结果过大');return JSON.parse(raw);}
 async function entities(ids,detail=true){if(!ids.length)return {};return (await get({action:'wbgetentities',ids:[...new Set(ids)].join('|'),props:detail?'labels|aliases|descriptions|claims':'labels|aliases|descriptions',languages:'zh|zh-hans|en'})).entities||{};}
 async function search(term){const r=await get({action:'wbsearchentities',search:term,language:/[\u3400-\u9fff]/.test(term)?'zh':'en',uselang:'zh',limit:'5'});const results=r.search||[],exact=results.filter(x=>norm(x.match?.text||x.label)===norm(term));return (exact.length?exact:results).map(x=>x.id).filter(id=>/^Q\d+$/.test(id));}
 async function cityFor(c){
  if(!c.city)return null;
  const cacheKey='journey-city-cache/v5/'+digest(JSON.stringify([c.city,c.destination]));const cached=await store.get(cacheKey,{type:'json'});if(cached&&now()-cached.at<86400000)return cached.city;
  const es=await entities(await search(c.city));const candidates=Object.entries(es).filter(([,e])=>point(e)&&names(e).some(n=>norm(n)===norm(c.city)));
  const cs=await entities(candidates.flatMap(([,e])=>countries(e)),false);
  const relevant=candidates.filter(([,e])=>countries(e).some(id=>names(cs[id]).some(n=>norm(n).length>=2&&norm(c.destination).includes(norm(n)))));
  // A city must be independently located AND belong to the requested country.
  // When the destination is only a city, a unique exact city match is sufficient.
  const pool=relevant.length?relevant:norm(c.destination)===norm(c.city)?candidates:[];
  const exactLabels=pool.filter(([,e])=>Object.values(e.labels||{}).some(v=>norm(v.value)===norm(c.city)));
  const best=exactLabels.length?exactLabels:pool;
  // A city and its civil parish may have separate Wikidata entities. They can
  // share a coarse search area when all candidates are within 10 km.
  const sameArea=best.length>1&&best.every(([,e])=>distance(point(e),point(best[0][1]))<10&&countries(e).some(id=>countries(best[0][1]).includes(id)));
  const selected=best.length===1||sameArea?best[0]:null;
  const city=selected?{id:selected[0],...point(selected[1]),countries:countries(selected[1])}:null;
  await store.setJSON(cacheKey,{at:now(),city});return city;
 }
 async function lookup(input){
  const c=context(input),cached=await store.get(key(input),{type:'json',consistency:'strong'});if(cached&&now()-cached.at<86400000)return cached.items;
  try{await store.setJSON('journey-place-limits/'+Math.floor(now()/1000),{at:now()},{onlyIfNew:true});}catch(e){if(e.code==='PRECONDITION_FAILED')fail(429,'地点查询较快，请稍后再试');throw e;}
  try{
   const es=await entities(await search(c.name)),city=await cityFor(c);
   const items=Object.entries(es).flatMap(([id,e])=>{const p=point(e);if(!p)return [];const exact=names(e).some(n=>norm(n)===norm(c.name)),matchRank=Object.values(e.labels||{}).some(v=>norm(v.value)===norm(c.name))?2:1;const countryMatch=!!city?.countries.some(id=>countries(e).includes(id));const nearby=!!city&&distance(p,city)<55;
    return [{id,label:e.labels?.['zh-hans']?.value||e.labels?.zh?.value||e.labels?.en?.value||c.name,description:e.descriptions?.zh?.value||e.descriptions?.en?.value||'',...p,source:'https://www.wikidata.org/wiki/'+id,match:exact&&nearby&&countryMatch?'exact-context':'needs-review',matchRank,contextCity:city?c.city:'',distanceKm:city?Math.round(distance(p,city)):null}];
   }).sort((a,b)=>(a.match==='exact-context'?-1:1)-(b.match==='exact-context'?-1:1));
   await store.setJSON(key(input),{at:now(),items});return items;
  }catch(e){if(e.status)throw e;fail(502,'地点检索暂不可用，位置仍保持待确认');}
 }
 async function select(input,id){const cached=await store.get(key(input),{type:'json',consistency:'strong'}),item=cached?.items.find(x=>x.id===id);if(!item||now()-cached.at>86400000)fail(400,'请先查询并选择有效地点');return {...item,matchMethod:'manual',confirmedAt:new Date(now()).toISOString()};}
 async function resolve(input){const items=await lookup(input),exact=items.filter(x=>x.match==='exact-context'),rank=Math.max(...exact.map(x=>x.matchRank)),best=exact.filter(x=>x.matchRank===rank);return best.length===1?{place:{...best[0],matchMethod:'automatic',matchedAt:new Date(now()).toISOString()},status:'matched'}:{place:null,status:items.length?'ambiguous':'unmatched'};}
 return {lookup,select,resolve};
}
