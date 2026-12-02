import {guestCookie,isGuestRequest,guestApiAllowed} from './guest-policy.mjs';
import {guestRead} from './guest-read.mjs';
import {personalJourneys} from './journeys.mjs';
import {aiSettings} from './ai-settings.mjs';
import {sessionUser as readSession} from './auth-session.mjs';
import {personalMemos} from './memos.mjs';
import {routeCatalog} from './route-catalog.mjs';
import {travelAi} from './travel-ai.mjs';
import {routeEdits,routeState} from './route-edits.mjs';
import {sharedLedgers} from './shared-ledgers.mjs';
import expenseCore from "../assets/expenses-core.js";
import { randomBytes, randomUUID, createHash, pbkdf2 as pbkdf2Callback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const pbkdf2=promisify(pbkdf2Callback);
const cookieName='__Host-travel_session';
const hash=value=>createHash('sha256').update(value).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const passwordHash=async(password,salt)=>(await pbkdf2(password,salt,600000,32,'sha256')).toString('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const maxBody=2*1024*1024;
function sameOrigin(request,url){
  // EdgeOne's Node adapter keeps the internal Host in request.url and forwards
  // the public host in eo-pages-host. Accept only this travel project's hosts.
  const publicHost=request.headers.get('eo-pages-host');
  const trustedHost=publicHost&&(publicHost==='travel.auspex-ai.cn'||publicHost==='travel-routes-4vepb7on.edgeone.dev'||/^travel-routes-dp[a-z0-9]+\.edgeone\.dev$/.test(publicHost));
  const expected=trustedHost?'https://'+publicHost:url.origin;
  return request.headers.get('origin')===expected;
}
export function validVault(v){return v&&v.schema===1&&Array.isArray(v.records)&&v.records.length<=100&&new Set(v.records.map(r=>r?.id)).size===v.records.length&&v.records.every(r=>r&&typeof r.id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(r.id)&&typeof r.title==='string'&&r.title.length<=100&&typeof r.updatedAt==='string'&&r.updatedAt.length<100&&(r.sourceRoute===undefined||typeof r.sourceRoute==="string"&&/^[a-z0-9-]{1,80}$/.test(r.sourceRoute))&&(r.ledger===undefined||expenseCore.valid(r.ledger))&&r.snapshot&&typeof r.snapshot==='object'&&!Array.isArray(r.snapshot)&&Array.isArray(r.history)&&r.history.length<=20&&r.history.every(h=>h&&typeof h.id==='string'&&h.id.length<100&&typeof h.label==='string'&&h.label.length<=200&&typeof h.at==='string'&&h.at.length<100&&h.snapshot&&typeof h.snapshot==='object'&&!Array.isArray(h.snapshot)));}
class ApiError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new ApiError(status,message);};
function storageErrorCode(error){
  const known=['MISSING_ENVIRONMENT','MISSING_PROJECT_ID','CREDENTIAL_ERROR','COS_ERROR','QUOTA_EXCEEDED','RATE_LIMITED','INVALID_KEY','INVALID_STORE_NAME'];
  const code=known.includes(error?.code)?error.code:'STORAGE_UNAVAILABLE';
  const status=error?.message?.match(/(?:COS returned |credential: )(\d{3})\b/)?.[1];
  return code+(status?'_'+status:'');
}
export function makeApi(store,{now=()=>Date.now(),rateLimit=true,adminNames=[],aiOptions={}}={}){
  const admins=new Set(adminNames);
  const publicUser=user=>({id:user.id,name:user.name,role:admins.has(user.name)?'admin':'user'});
  const isDisabled=async user=>!!(await read('account-status/'+user.id))?.disabled;
  const read=key=>store.get(key,{type:'json',consistency:'strong'});
  const list=prefix=>store.list({prefix,consistency:'strong'});
  const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff',...headers}});
  async function body(request){
    if(Number(request.headers.get('content-length'))>maxBody)fail(413,'旅行资料过大，请减少历史版本后重试');
    // EdgeOne replaces Request.body with parsed JSON and preserves the bytes.
    // Standard Request objects still use the bounded stream reader below.
    let bytes;
    if(Buffer.isBuffer(request._rawBodyBuffer)){
      if(request._rawBodyBuffer.length>maxBody)fail(413,'旅行资料过大，请减少历史版本后重试');
      bytes=request._rawBodyBuffer;
    }else{
      const reader=request.body?.getReader?.();if(!reader)fail(400,'缺少请求内容');let size=0;const chunks=[];
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBody){await reader.cancel();fail(413,'旅行资料过大，请减少历史版本后重试');}chunks.push(value);}
      bytes=Buffer.concat(chunks);
    }
    try{return JSON.parse(bytes.toString('utf8'));}catch{fail(400,'请求格式不正确');}
  }
  async function reserveRate(name){if(!rateLimit)return;const bucket=Math.floor(now()/900000);const prefix='limits/'+hash(name)+'/'+bucket+'/';for(let i=0;i<15;i++){try{await store.setJSON(prefix+i,{at:now()},{onlyIfNew:true});return;}catch(error){if(error.code!=='PRECONDITION_FAILED')throw error;}}fail(429,'尝试次数较多，请 15 分钟后再试');}
  // Deduplicate within one GET only. Separate requests still read current revocation
  // state; mutations and the post-AI save guard always re-read their session.
  const readSessions=new WeakMap();
  const sessionUser=request=>{
    if(request.method!=='GET')return readSession(store,request,now);
    if(!readSessions.has(request))readSessions.set(request,readSession(store,request,now));
    return readSessions.get(request);
  };
  async function sessionResponse(user,extra={}){const access=await read('account-status/'+user.id);if(access?.disabled)fail(403,'此账号已停用，请联系管理员');const raw=token();await store.setJSON('sessions/'+hash(raw),{userId:user.id,accountKey:hash(user.name),authVersion:user.authVersion,accessVersion:access?.version||null,expiresAt:now()+30*86400000});return json({user:publicUser(user),...extra},200,{'Set-Cookie':`${cookieName}=${raw}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000`});}
  async function latest(userId){const prefix='vaults/'+userId+'/';const {blobs}=await list(prefix);const keys=blobs.map(b=>b.key).filter(k=>/^\d{12}\.json$/.test(k.slice(prefix.length))).sort();if(!keys.length)return {revision:0,vault:{schema:1,records:[]},keys:[]};const value=await read(keys.at(-1));if(!value)fail(503,'同步暂不可用，请稍后重试');return {...value,keys};}
  const settings=aiSettings({store,json,body,fail,sessionUser,admins,now,baseConfig:aiOptions.config});
  const journeys=async(request,id,action)=>personalJourneys({store,json,body,fail,sessionUser,now,aiOptions:{...aiOptions,config:await settings.resolve(request)}})(request,id,action);
  const memos=personalMemos({store,read,list,body,json,fail,now});
  const shared=sharedLedgers({store,read,list,body,json,fail,now,reserveRate,latest});
  const routes=routeEdits({store,json,body,fail,sessionUser,admins,now});
  const catalog=routeCatalog({store,json,body,fail,sessionUser,admins,now,routeState});
  const ai=async(request,action,slug)=>travelAi({store,json,body,fail,sessionUser,admins,now,routes,...aiOptions,config:await settings.resolve(request)})(request,action,slug);
  return async function handle(request){
    try{
      const url=new URL(request.url);const path=url.pathname.replace(/\/$/,'');
      if(!['GET','POST','PUT'].includes(request.method))return json({error:'Method not allowed'},405);
      if(request.method!=='GET'&&(!sameOrigin(request,url)||request.headers.get('x-travel-request')!=='1'||!request.headers.get('content-type')?.startsWith('application/json')))fail(403,'请从旅行网站提交此操作');
      const currentSession=await sessionUser(request);
      if(!/^\/api\/cloud\/(?:me|login|register|recover|logout|health|guest)$/.test(path)&&!currentSession){
        if(!isGuestRequest(request))fail(401,'请先登录旅行站');
        if(!guestApiAllowed(request))fail(403,'访客只能查看公共行程，请登录后使用其他功能');
        return await guestRead({store,request,json,fail});
      }
      if(path==='/api/cloud/guest'&&request.method==='POST'){const exit=(await body(request))?.exit===true;return json({guest:!exit},200,{'Set-Cookie':`${guestCookie}=${exit?'':'1'}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${exit?0:86400}`});}
      if(path==='/api/cloud/admin/ai-settings')return await settings.handle(request);
      const journeyMatch=path.match(/^\/api\/cloud\/journeys(?:\/([a-z0-9-]+)(?:\/([a-z-]+))?)?$/);
      if(journeyMatch)return await journeys(request,journeyMatch[1],journeyMatch[2]);
      if(path==='/api/cloud/admin/ai-usage')return await ai(request,'usage');
      if(path==='/api/cloud/ai/status')return await ai(request,'status');
      const aiMatch=path.match(/^\/api\/cloud\/routes\/([a-z0-9-]+)\/ai\/(propose|apply)$/);
      if(aiMatch)return await ai(request,aiMatch[2],aiMatch[1]);
      if(path==='/api/cloud/routes')return await catalog(request);
      const routeMatch=path.match(/^\/api\/cloud\/routes\/([a-z0-9-]+)(?:\/(history|access))?$/);
      if(routeMatch)return await routes(request,routeMatch[1],routeMatch[2]);
      if(path==='/api/cloud/health')return json({ok:true,version:1});
      if(path==='/api/cloud/me'&&request.method==='GET'){
        const current=currentSession,guest=!current&&isGuestRequest(request),slug=url.searchParams.get('trip');
        let access;
        if(slug&&(current||guest)){
          if(!/^[a-z0-9-]{1,80}$/.test(slug))fail(400,'行程标识无效');
          if(current)access=await (await routes(request,slug,'access')).json();
          else {
            const routeUrl=new URL('/api/cloud/routes/'+slug+'/access',request.url);
            access=await (await guestRead({store,request:new Request(routeUrl,{headers:request.headers}),json,fail})).json();
          }
        }
        return json({user:current?publicUser(current.user):null,guest,...(access?{access}:{} )});
      }
      if(['/api/cloud/register','/api/cloud/login','/api/cloud/recover'].includes(path)&&request.method==='POST'){
        const input=await body(request);if(!input||typeof input!=='object')fail(400,'请求格式不正确');const name=typeof input.name==='string'?input.name.trim().toLowerCase():'';const password=input.password;
        if(!/^[a-z0-9][a-z0-9_-]{3,39}$/.test(name)||typeof password!=='string'||password.length<6||password.length>128)fail(400,'账号需 4–40 位字母、数字或下划线，密码需 6–128 位');
        await reserveRate(name);const key=hash(name);let user=await read('users/'+key);
        if(path.endsWith('/register')){
          await reserveRate('global-registration');
          if(user)fail(409,'这个账号名已经被使用');if(admins.has(name))fail(403,'管理账号不能通过公开注册创建');const recoveryCode=token();const salt=randomBytes(16).toString('hex');user={id:randomUUID(),name,salt,passwordHash:await passwordHash(password,salt),recoveryHash:hash(recoveryCode),authVersion:randomUUID(),createdAt:now()};
          try{await store.setJSON('users/'+key,user,{onlyIfNew:true});}catch(error){if(error.code==='PRECONDITION_FAILED')fail(409,'这个账号名已经被使用');throw error;}
          return sessionResponse(user,{recoveryCode});
        }
        if(path.endsWith('/recover')){
          if(user&&await isDisabled(user))fail(403,'此账号已停用，请联系管理员');
          const code=typeof input.recoveryCode==='string'?input.recoveryCode.trim():'';
          const temporary=/^reset_[a-zA-Z0-9_-]{43}$/.test(code);
          const reset=user&&temporary?await read('account-resets/'+user.id):null;
          const access=user?await read('account-status/'+user.id):null;
          const validTemporary=reset&&!admins.has(user.name)&&equal(hash(code),reset.codeHash)&&reset.expiresAt>now()&&reset.authVersion===user.authVersion&&(reset.accessVersion||null)===(access?.version||null);
          if(!user||!(temporary?validTemporary:equal(hash(code),user.recoveryHash)))fail(401,'账号或恢复码不正确，临时重置码也可能已失效');
          const recoveryCode=token(),salt=randomBytes(16).toString('hex');
          const next={...user,salt,passwordHash:await passwordHash(password,salt),recoveryHash:hash(recoveryCode),authVersion:randomUUID()};
          if(temporary){
            // Only one consumer may claim a code, including concurrent requests.
            // Credential/access versions invalidate codes after recovery or suspension.
            const latestReset=await read('account-resets/'+user.id),latestUser=await read('users/'+key),latestAccess=await read('account-status/'+user.id);
            if(!equal(latestReset?.codeHash,reset.codeHash)||reset.expiresAt<=now()||latestUser?.authVersion!==reset.authVersion||latestAccess?.disabled||(latestAccess?.version||null)!==(reset.accessVersion||null))fail(401,'临时重置码已失效，请联系管理员重新生成');
            try{await store.setJSON('account-reset-claims/'+reset.codeHash,{userId:user.id,at:now(),expiresAt:reset.expiresAt},{onlyIfNew:true});}
            catch(error){if(error.code==='PRECONDITION_FAILED')fail(401,'临时重置码已使用，请联系管理员重新生成');throw error;}
          }
          await store.setJSON('users/'+key,next);return sessionResponse(next,{recoveryCode});
        }
        const actual=await passwordHash(password,user?.salt||'00000000000000000000000000000000');if(!user||!equal(actual,user.passwordHash))fail(401,'账号或密码不正确');if(await isDisabled(user))fail(403,'此账号已停用，请联系管理员');return sessionResponse(user);
      }
      if(path==='/api/cloud/logout'&&request.method==='POST'){const current=await sessionUser(request);if(current)await store.delete(current.sessionKey);return json({ok:true},200,{'Set-Cookie':`${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`});}
      if(path.startsWith('/api/cloud/admin/')){
        const current=await sessionUser(request);if(!current)fail(401,'请先登录旅行账号');if(!admins.has(current.user.name))fail(403,'仅管理员可以访问');
        if(path==='/api/cloud/admin/reset-code'&&request.method==='POST'){
          const input=await body(request);
          const name=typeof input?.name==='string'?input.name.trim().toLowerCase():'';
          if(!/^[a-z0-9][a-z0-9_-]{3,39}$/.test(name))fail(400,'账号名无效');
          const target=await read('users/'+hash(name));if(!target)fail(404,'账号不存在');
          if(admins.has(target.name))fail(403,'管理账号请使用本人保存的恢复码找回');
          const access=await read('account-status/'+target.id);if(access?.disabled)fail(403,'账号已停用，请先确认是否恢复使用');
          await reserveRate('admin-reset:'+current.user.id);await reserveRate('admin-reset-target:'+target.id);
          const resetCode='reset_'+token(),expiresAt=now()+30*60*1000;
          await store.setJSON('account-resets/'+target.id,{codeHash:hash(resetCode),authVersion:target.authVersion,accessVersion:access?.version||null,createdAt:now(),expiresAt,issuedBy:current.user.id});
          return json({name:target.name,resetCode,expiresAt:new Date(expiresAt).toISOString()});
        }
        if(path==='/api/cloud/admin/users'&&request.method==='GET'){
          const cursor=url.searchParams.get('cursor')||undefined;if(cursor&&cursor.length>2000)fail(400,'分页参数无效');
          const page=await store.list({prefix:'users/',cursor,limit:20,paginate:false,consistency:'strong'});
          const users=[];
          for(let offset=0;offset<page.blobs.length;offset+=5){
            const batch=await Promise.all(page.blobs.slice(offset,offset+5).map(async blob=>{
              const account=await read(blob.key);if(!account)return null;
              const [state,disabled]=await Promise.all([latest(account.id),isDisabled(account)]);
              return {...publicUser(account),createdAt:account.createdAt,disabled,tripCount:state.vault.records.length,expenseCount:state.vault.records.reduce((sum,record)=>sum+(record.ledger?.entries.filter(entry=>!entry.deleted).length||0),0),updatedAt:state.at||null};
            }));users.push(...batch.filter(Boolean));
          }
          return json({users,nextCursor:page.cursor||null});
        }
        if(path==='/api/cloud/admin/status'&&request.method==='POST'){
          const input=await body(request);if(!input||typeof input.name!=='string'||typeof input.disabled!=='boolean')fail(400,'账号状态参数无效');
          const name=input.name.trim().toLowerCase();if(!/^[a-z0-9][a-z0-9_-]{3,39}$/.test(name))fail(400,'账号名无效');
          const target=await read('users/'+hash(name));if(!target)fail(404,'账号不存在');
          if(admins.has(target.name))fail(403,'管理账号不能被停用');
          const previous=await read('account-status/'+target.id);
          const state={disabled:input.disabled,version:input.disabled?randomUUID():previous?.version||null,by:current.user.id,at:now()};
          await store.setJSON('account-status/'+target.id,state);
          return json({ok:true,user:{...publicUser(target),disabled:state.disabled}});
        }
        fail(404,'管理接口不存在');
      }
      if(path==='/api/cloud/ledgers'||path.startsWith('/api/cloud/ledgers/')){
        const current=await sessionUser(request);if(!current)fail(401,'请先登录旅行账号');
        return await shared(request,current.user,url);
      }
      if(path==='/api/cloud/memos'){
        const current=await sessionUser(request);if(!current)fail(401,'请先登录旅行账号');
        return await memos(request,current.user);
      }
      if(path==='/api/cloud/vault'){
        const current=await sessionUser(request);if(!current)fail(401,'请先登录旅行账号');const state=await latest(current.user.id);
        if(request.method==='GET')return json({revision:state.revision,vault:state.vault});
        if(request.method!=='PUT')fail(405,'Method not allowed');const input=await body(request);if(!input||typeof input!=='object')fail(400,'旅行资料格式不正确');
        if(!Number.isSafeInteger(input.baseRevision)||input.baseRevision<0||!validVault(input.vault)||typeof input.operationId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(input.operationId))fail(400,'旅行资料格式不正确');
        if(state.operationId===input.operationId)return json({revision:state.revision,vault:state.vault});
        if(input.baseRevision!==state.revision)return json({error:'另一台设备更新了旅行，请合并后重试',revision:state.revision,vault:state.vault},409);
        const revision=state.revision+1;const key='vaults/'+current.user.id+'/'+String(revision).padStart(12,'0')+'.json';
        try{await store.setJSON(key,{revision,vault:input.vault,operationId:input.operationId,at:now()},{onlyIfNew:true});}catch(error){if(error.code==='PRECONDITION_FAILED'){const fresh=await latest(current.user.id);return json({error:'另一台设备更新了旅行，请合并后重试',revision:fresh.revision,vault:fresh.vault},409);}throw error;}
        // Keep a bounded journal; newer concurrent revisions are never deleted.
        await Promise.allSettled(state.keys.slice(0,Math.max(0,state.keys.length-19)).map(old=>store.delete(old)));
        return json({revision,vault:input.vault});
      }
      return json({error:'Not found'},404);
    }catch(error){return json({error:error instanceof ApiError?error.message:'云同步暂不可用，本机修改仍保留',...error instanceof ApiError?{}:{code:storageErrorCode(error)}},error instanceof ApiError?error.status:503);}finally{readSessions.delete(request);}
  };
}
