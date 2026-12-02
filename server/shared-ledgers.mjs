import {randomInt, randomUUID, createHash} from 'node:crypto';
import core from '../assets/expenses-core.js';
import kitCore from '../assets/kit-core.js';
const hash=s=>createHash('sha256').update(s).digest('hex');
const validId=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(s);
export function sharedLedgers({store,read,list,body,json,fail,now,reserveRate,latest}) {
  const memberKey=(user,id)=>'ledger-members/'+user.id+'/'+id;
  async function state(id){
    const prefix='shared-ledgers/'+id+'/';
    const {blobs}=await list(prefix);const keys=blobs.map(b=>b.key).filter(k=>/\d{12}\.json$/.test(k)).sort();
    const value=keys.length?await read(keys.at(-1)):null;
    if(!value)fail(404,'账本不存在');return value;
  }
  async function save(id,previous,next){
    const revision=(previous?.revision||0)+1;
    try{await store.setJSON('shared-ledgers/'+id+'/'+String(revision).padStart(12,'0')+'.json',{...next,revision},{onlyIfNew:true});}
    catch(e){if(e.code==='PRECONDITION_FAILED')fail(409,'有人刚刚更新了账本，请保留填写内容，刷新后核对再保存');throw e;}
    return {...next,revision};
  }
  function project(s,m,user){
    if(s.closed)return {id:s.record.id,shared:{revision:s.revision,owner:s.ownerId===user.id,sourceId:s.ownerId===user.id?s.sourceId:null,closed:true}};
    const ledger=structuredClone(s.record.ledger);
    ledger.selfId=ledger.people.some(p=>p.id===m.selfId)?m.selfId:ledger.selfId;
    ledger.personalBudgetCents=m.personalBudgetCents??null;
    return {...s.record,ledger,shared:{revision:s.revision,owner:s.ownerId===user.id,sourceId:s.ownerId===user.id?s.sourceId:null,closed:!!s.closed}};
  }
  async function access(user,id){
    if(!validId(id))fail(400,'账本编号无效');
    const m=await read(memberKey(user,id));if(!m)fail(403,'请先用邀请码加入这个账本');
    const s=await state(id);if(s.closed)fail(410,'账本已被创建者关闭');return {s,m};
  }
  async function invite(input,user){
    await reserveRate('ledger-code-account:'+user.id);
    if(typeof input?.code!=='string'||!/^\d{6}$/.test(input.code))fail(400,'请输入 6 位数字邀请码');
    const i=await read('ledger-invites/'+hash(input.code));
    if(!i||i.expiresAt<=now())fail(404,'邀请码无效或已过期');
    const s=await state(i.id);if(s.closed||s.inviteCode!==input.code)fail(404,'邀请码无效或已过期');return s;
  }
  // The travel kit (checklist, private stay notes, contacts, visits) belongs to a shared ledger's members
  // but lives in its own revision chain, so ticking a checklist never collides with saving an expense.
  async function kitState(id){
    const prefix='shared-kits/'+id+'/';
    const {blobs}=await list(prefix);const keys=blobs.map(b=>b.key).filter(k=>/\d{12}\.json$/.test(k)).sort();
    if(!keys.length)return {revision:0,kit:kitCore.blank(),keys};
    const value=await read(keys.at(-1));if(!value)fail(503,'同行空间暂时无法读取，请稍后重试');
    return {...value,keys};
  }
  async function kit(request,user,id){
    await access(user,id);
    const current=await kitState(id);
    if(request.method==='GET')return json({revision:current.revision,kit:current.kit});
    if(request.method!=='PUT')fail(405,'Method not allowed');
    const input=await body(request);
    if(!input||typeof input!=='object'||!Number.isSafeInteger(input.baseRevision)||input.baseRevision<0||!kitCore.valid(input.kit))fail(400,'同行空间资料格式不正确');
    // Clients merge per item and retry, so a stale base simply returns the newer copy.
    if(input.baseRevision!==current.revision)return json({error:'同行人刚刚更新了同行空间',revision:current.revision,kit:current.kit},409);
    const revision=current.revision+1,next=kitCore.compact(input.kit,now());
    try{await store.setJSON('shared-kits/'+id+'/'+String(revision).padStart(12,'0')+'.json',{revision,kit:next,by:user.id,at:now()},{onlyIfNew:true});}
    catch(e){if(e.code==='PRECONDITION_FAILED'){const fresh=await kitState(id);return json({error:'同行人刚刚更新了同行空间',revision:fresh.revision,kit:fresh.kit},409);}throw e;}
    await Promise.allSettled(current.keys.slice(0,Math.max(0,current.keys.length-9)).map(old=>store.delete(old)));
    return json({revision,kit:next});
  }
  return async(request,user,url)=>{
    const path=url.pathname.replace(/\/$/,'').slice('/api/cloud/ledgers'.length);
    const kitPath=path.match(/^\/([a-zA-Z0-9_-]{1,100})\/kit$/);
    if(kitPath)return kit(request,user,kitPath[1]);
    if(path===''&&request.method==='GET'){
      const {blobs}=await list('ledger-members/'+user.id+'/');const records=[];
      for(let n=0;n<blobs.length;n+=5)records.push(...await Promise.all(blobs.slice(n,n+5).map(async b=>{const m=await read(b.key);return project(await state(b.key.split('/').at(-1)),m,user);})));return json({records});
    }
    if(request.method!=='POST'&&request.method!=='PUT')fail(405,'Method not allowed');
    const input=await body(request);
    if(!input||typeof input!=='object')fail(400,'请求格式不正确');
    if(path==='/lookup'||path==='/join'){
      const s=await invite(input,user);
      if(path==='/lookup')return json({title:s.record.title,people:s.record.ledger.people});
      if(!s.record.ledger.people.some(p=>p.id===input.personId))fail(400,'请选择你在账本中的姓名');
      const key=memberKey(user,s.record.id);let m=await read(key);
      if(!m){const {blobs}=await list('ledger-members/'+user.id+'/');if(blobs.length>=100)fail(400,'最多加入 100 本账本');m={selfId:input.personId,personalBudgetCents:null};await store.setJSON(key,m);}
      return json({record:project(s,m,user)});
    }
    if(path==='/share'){
      await reserveRate('ledger-create:'+user.id);
      if(!validId(input.sourceId))fail(400,'账本编号无效');
      // A deterministic identity makes concurrent first-time shares converge.
      const id='shared-'+hash(user.id+':'+input.sourceId).slice(0,40);
      let s;
      try{s=await state(id);}catch(e){if(e.status!==404)throw e;}
      if(!s){
        const own=await latest(user.id),r=own.vault.records.find(r=>r.id===input.sourceId);
        if(!r?.ledger)fail(400,'请先将这个账本同步到当前账号');
        if(JSON.stringify(r.ledger)!==input.expectedLedger||r.title!==input.expectedTitle)fail(409,'账本还有未同步的修改，请同步后再分享');
        const ledger=structuredClone(r.ledger);const self=ledger.people.find(p=>p.id===ledger.selfId);if(self?.name==='我')self.name=user.name;
        s=await save(id,null,{ownerId:user.id,sourceId:r.id,record:{id,title:r.title,updatedAt:new Date(now()).toISOString(),...(r.sourceRoute?{sourceRoute:r.sourceRoute}:{}),ledger}});
      }
      if(s.closed)fail(410,'这个共享账本已关闭');
      const m={selfId:s.record.ledger.selfId,personalBudgetCents:s.record.ledger.personalBudgetCents};
      if(!await read(memberKey(user,id)))await store.setJSON(memberKey(user,id),m);
      return json({record:project(s,await read(memberKey(user,id)),user)});
    }
    const match=path.match(/^\/([a-zA-Z0-9_-]+)(?:\/(invite|close))?$/);if(!match)fail(404,'接口不存在');
    const [,id,action]=match;const {s,m}=await access(user,id);
    if(action==='invite'){
      if(s.ownerId!==user.id)fail(403,'只有创建者可以生成邀请码');
      if(s.inviteCode&&s.inviteExpiresAt>now()&&!input.reset)return json({code:s.inviteCode,expiresAt:s.inviteExpiresAt});
      await reserveRate('ledger-invite:'+user.id);
      for(let n=0;n<30;n++){
        const code=String(randomInt(0,1000000)).padStart(6,'0'),expiresAt=now()+7*86400000;
        try{await store.setJSON('ledger-invites/'+hash(code),{id,expiresAt},{onlyIfNew:true});}catch(e){if(e.code==='PRECONDITION_FAILED')continue;throw e;}
        await save(id,s,{...s,inviteCode:code,inviteExpiresAt:expiresAt});return json({code,expiresAt});
      }fail(503,'邀请码生成繁忙，请稍后重试');
    }
    if(input.baseRevision!==s.revision)fail(409,'有人刚刚更新了账本，请保留填写内容，刷新后核对再保存');
    if(action==='close'){
      if(s.ownerId!==user.id)fail(403,'只有创建者可以关闭账本');
      if(input.title!==s.record.title)fail(400,'请输入完整账本名称');
      return json({record:project(await save(id,s,{...s,closed:true}),m,user)});
    }
    const r=input.record;
    if(!r||typeof r.title!=='string'||!r.title.trim()||r.title.length>100||!core.valid(r.ledger)||(r.sourceRoute!==undefined&&!/^[a-z0-9-]{1,80}$/.test(r.sourceRoute)))fail(400,'账本格式不正确');
    // Each member's "me" and personal budget are independent preferences.
    const ledger=structuredClone(r.ledger);ledger.selfId=ledger.people.some(p=>p.id===s.record.ledger.selfId)?s.record.ledger.selfId:ledger.people[0].id;ledger.personalBudgetCents=s.record.ledger.personalBudgetCents;
    const next=await save(id,s,{...s,record:{id,title:r.title.trim(),updatedAt:new Date(now()).toISOString(),...(r.sourceRoute?{sourceRoute:r.sourceRoute}:{}),ledger},operationId:randomUUID()});
    const prefs={selfId:r.ledger.selfId,personalBudgetCents:r.ledger.personalBudgetCents};await store.setJSON(memberKey(user,id),prefs);
    return json({record:project(next,prefs,user)});
  };
}
