// Isolated local acceptance server: no production credentials, data or provider calls.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeApi} from '../server/sync-api.mjs';
import {middleware} from '../middleware.js';
const data=new Map();
const store={get:async k=>structuredClone(data.get(k)||null),setJSON:async(k,v,o={})=>{if(o.onlyIfNew&&data.has(k))throw Object.assign(new Error('exists'),{code:'PRECONDITION_FAILED'});data.set(k,structuredClone(v));},delete:async k=>data.delete(k),list:async({prefix})=>({blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})};
const api=makeApi(store,{rateLimit:false});
const root=fileURLToPath(new URL('../dist',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.txt':'text/plain'};
const port=Number(process.env.PORT||8787),origin='http://localhost:'+port;
createServer(async(req,res)=>{
 try{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const request=new Request(origin+req.url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});
  const url=new URL(request.url);
  const next=async()=>{
   if(url.pathname.startsWith('/api/cloud/'))return api(request);
   if(url.pathname.startsWith('/api/'))return Response.json({error:'本地预览不请求外部天气、汇率或 AI 服务'},{status:503});
   let path=resolve(root,'.'+decodeURIComponent(url.pathname));if(!path.startsWith(root+'/')&&path!==root)return new Response('',{status:404});
   try{if((await stat(path)).isDirectory())path=resolve(path,'index.html');return new Response(await readFile(path),{headers:{'Content-Type':types[extname(path)]||'application/octet-stream'}});}catch{return new Response('Not found',{status:404});}
  };
  const result=await middleware({request,next},async(url,options)=>api(new Request(url,options)));
  res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
 }catch(error){console.error(error.message);res.writeHead(500);res.end('Preview error');}
}).listen(port,'127.0.0.1',()=>console.log('Isolated login preview: '+origin+' (memory-only accounts)'));
