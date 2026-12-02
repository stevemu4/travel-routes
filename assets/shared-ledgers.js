(() => {
  const bridge=window.travelSyncBridge,core=window.TravelExpenses,merger=window.TravelLedgerMerge;
  // Both modules are required to upload safely; without them shared ledgers stay disabled rather than risk a bad write.
  if(!bridge||!core||!merger){console.error('Shared ledgers need expenses-core.js and ledger-merge.js');return;}
  // `user` is a signed-in account. `offlineUser` only selects this device's saved copy and never
  // counts as authentication: every server call still requires `user`.
  let user=null,offlineUser=null,epoch=0,records=[],ready=true,api=null,sync=null,inflight=null;
  // Offline outbox: id -> {base: the last ledger the server confirmed}. The local record already holds the edits.
  let pending=new Map(),conflicts=new Map(),failures=new Map();const flushing=new Map();
  const clone=v=>JSON.parse(JSON.stringify(v));
  const changed=()=>window.dispatchEvent(new CustomEvent('travel-records-change'));
  const owner=()=>user||offlineUser;
  const key=()=>'travel-shared:v1:'+owner().id;
  const requireAccount=()=>{if(!user)throw new Error(offlineUser?'当前未连接账号，联网并重新连接后再操作':'请先登录，再分享或加入账本');if(!api)throw new Error('账号功能正在加载，请稍后重试');};
  function persist(){
    if(!owner())return true;
    try{localStorage.setItem(key(),JSON.stringify({records,pending:[...pending],conflicts:[...conflicts],failures:[...failures]}));return true;}catch{return false;}
  }
  function restore(){
    records=[];pending=new Map();conflicts=new Map();failures=new Map();
    if(!owner())return false;
    try{
      const saved=JSON.parse(localStorage.getItem(key())||'null');
      if(!saved||!Array.isArray(saved.records))return false;
      records=saved.records.filter(r=>r&&typeof r.id==='string'&&r.shared&&(r.shared.closed||core.valid(r.ledger)));
      pending=new Map((saved.pending||[]).filter(([id,p])=>records.some(r=>r.id===id)&&core.valid(p?.base)));
      conflicts=new Map((saved.conflicts||[]).filter(([id,items])=>typeof id==='string'&&Array.isArray(items)));
      failures=new Map((saved.failures||[]).filter(([id,value])=>typeof id==='string'&&typeof value==='string'));
      return true;
    }catch{return false;}
  }
  function put(record){records=records.filter(r=>r.id!==record.id);records.push(record);persist();changed();return clone(record);}
  const snapshot=()=>({records:clone(records),pending:new Map(pending),conflicts:new Map(conflicts),failures:new Map(failures)});
  function rollback(saved){({records,pending,conflicts,failures}=saved);}
  function commit(saved){if(!persist()){rollback(saved);throw new Error('此设备存储空间不足，修改未能保存，请保留输入后重试');}}
  function keepConflicts(id,items){
    if(!items.length)return;
    const previous=snapshot(),all=[...(conflicts.get(id)||[])];
    for(const item of items)if(!all.some(existing=>merger.same(existing,item)))all.push(clone(item));
    conflicts.set(id,all);commit(previous);
  }
  async function refresh(){
    if(!user||!api)return;if(inflight)return inflight;
    const run=epoch;
    const task=(async()=>{
      const value=await api('ledgers');if(run!==epoch)return;
      records=value.records.map(r=>{
        const local=records.find(x=>x.id===r.id);
        // A ledger with unsent edits keeps showing them; the server copy is merged in when it is flushed.
        if(local&&pending.has(r.id))return {...local,title:r.title,shared:r.shared};
        return local?.shared.revision>r.shared.revision?local:r;
      });
      for(const id of [...pending.keys()])if(!records.some(r=>r.id===id)){pending.delete(id);failures.set(id,'这个共享账本已关闭或你已不在成员中，离线修改未能上传');}
      ready=true;persist();changed();
      for(const id of pending.keys())flush(id,value.records.find(r=>r.id===id));
    })();
    inflight=task;try{await task;}finally{if(inflight===task)inflight=null;}
  }
  async function request(path,data){requireAccount();const run=epoch;const value=await api('ledgers/'+path,{method:'POST',data});if(run!==epoch)throw new Error('账号已切换，请在当前账号重新操作');return value;}

  // Upload one ledger's offline edits. Safe to call repeatedly; one run per ledger at a time.
  function flush(id,knownRemote){
    if(flushing.has(id))return flushing.get(id);
    if(!user||!api||navigator.onLine===false||!pending.has(id))return Promise.resolve();
    const run=epoch;
    const task=(async()=>{
      let remote=knownRemote||null;
      for(let attempt=0;attempt<4;attempt++){
        const record=records.find(r=>r.id===id),entry=pending.get(id);
        if(run!==epoch||!record||!entry)return;
        try{
          if(!remote){const value=await api('ledgers');if(run!==epoch)return;remote=value.records.find(r=>r.id===id);}
          if(!remote||remote.shared.closed){pending.delete(id);failures.set(id,'这个共享账本已关闭或你已不在成员中，离线修改未能上传');persist();changed();return;}
          const sending=clone(record.ledger);
          const result=merger.merge(entry.base,sending,remote.ledger,core.validate);
          // Persist rejected local versions before any server write can replace the local record.
          keepConflicts(id,result.conflicts);
          const value=await request(id,{baseRevision:remote.shared.revision,record:{...remote,title:remote.title,ledger:result.ledger}});
          if(run!==epoch)return;
          const now=records.find(r=>r.id===id);
          if(now&&!merger.same(now.ledger,sending)){
            // More edits arrived while uploading: keep them and go again from the new server copy.
            const again=merger.merge(sending,now.ledger,value.record.ledger,core.validate);
            keepConflicts(id,again.conflicts);const previous=snapshot();
            pending.set(id,{base:clone(value.record.ledger)});
            records=records.map(r=>r.id===id?{...value.record,ledger:again.ledger}:r);remote=value.record;
            commit(previous);changed();continue;
          }
          const previous=snapshot();pending.delete(id);failures.delete(id);
          records=records.map(r=>r.id===id?value.record:r);commit(previous);changed();return;
        }catch(error){
          if(run!==epoch)return;
          if(error.status===409){remote=null;continue;}
          // Validation and permission errors will not fix themselves; keep the edits and say why.
          if(error.status===400||error.status===403||error.status===410||error.message.includes('存储空间')){failures.set(id,error.message);persist();changed();return;}
          return; // Network trouble: stay queued and retry on the next refresh, reconnect or timer.
        }
      }
    })().finally(()=>{if(flushing.get(id)===task)flushing.delete(id);});
    flushing.set(id,task);return task;
  }

  async function update(id,patch,expected,field='ledger'){
    const record=records.find(r=>r.id===id);
    if(!record||record.shared.closed)throw new Error('账本已关闭或尚未加载');
    if((field==='ledger'?JSON.stringify(record.ledger):record[field])!==expected)throw new Error('账本已在其他设备更新，请保留当前内容，关闭后重新核对');
    if(field!=='ledger'){
      // Renaming and linking stay online-only: they are rare and must not race a queued ledger upload.
      requireAccount();if(pending.has(id))throw new Error('这个账本还有修改等待同步，联网同步完成后再改名称');
      try{const value=await request(id,{baseRevision:record.shared.revision,record:{...record,...patch}});return put(value.record);}
      catch(error){if(error.status===409)await refresh().catch(()=>{});throw error;}
    }
    if(!owner())throw new Error('请先登录，再修改共享账本');
    core.validate(patch.ledger);
    const previous=snapshot();
    if(!pending.has(id))pending.set(id,{base:clone(record.ledger)});
    records=records.map(r=>r.id===id?{...r,ledger:clone(patch.ledger),updatedAt:new Date().toISOString()}:r);
    // Fail closed even if navigator says online: network reachability is not durability.
    commit(previous);
    changed();
    const upload=flush(id);
    // Online: give the upload a moment so "saved" normally means "everyone can see it". Never block on a bad network.
    if(user&&navigator.onLine!==false)await Promise.race([upload,new Promise(resolve=>setTimeout(resolve,4000))]);
    return clone(records.find(r=>r.id===id));
  }
  window.travelShared={
    configure(options){api=options.api;sync=options.synchronize;},
    setAccount(next){epoch++;user=next;offlineUser=null;inflight=null;flushing.clear();const cached=restore();ready=!next||cached;},
    // Called when the page starts without a connection: show this account's saved shared ledgers.
    setOfflineAccount(identity){epoch++;user=null;offlineUser=identity&&typeof identity.id==='string'?{id:identity.id,name:identity.name}:null;inflight=null;flushing.clear();restore();ready=true;changed();},
    get user(){return user;},get ready(){return ready;},get offline(){return !user&&!!offlineUser;},
    getRecords(){if(!ready)return [];const sources=new Set(records.map(r=>r.shared.sourceId).filter(Boolean));return [...bridge.getRecords().filter(r=>!sources.has(r.id)),...clone(records.filter(r=>!r.shared.closed))];},
    refresh,
    pendingCount(){return pending.size;},
    // One line for the ledger footer. Conflicts are reported once the upload that found them finishes.
    statusText(id){
      if(id&&failures.has(id))return '共享账本 · 有修改未能同步：'+failures.get(id)+'。修改仍保存在此设备';
      const list=id?conflicts.get(id):null;
      if(list?.length)return '共享账本 · 已同步，但有 '+list.length+' 处与同行人同时修改：'+list.slice(0,3).map(c=>'「'+c.title+'」'+c.reason).join('；')+(list.length>3?' 等':'')+'。请核对后按需重新填写';
      if(id?pending.has(id):pending.size)return '共享账本 · 修改已保存在此设备，'+(user&&navigator.onLine!==false?'正在同步给同行人…':'联网后自动同步给同行人');
      if(!user&&offlineUser)return '共享账本 · 当前离线，显示此设备上次同步的内容，可以继续记账';
      return id?'共享账本 · 已同步给所有成员':'共享账本随账号同步，没网时也可以记账，联网后自动上传。';
    },
    conflictsFor(id){return clone(conflicts.get(id)||[]);},
    clearConflicts(id){const previous=snapshot();conflicts.delete(id);commit(previous);changed();},
    async share(source){requireAccount();const run=epoch;let record=records.find(r=>r.id===source.id);if(!record){await sync();if(run!==epoch)throw new Error('账号已切换，请重新打开账本');const value=await request('share',{sourceId:source.id,expectedLedger:JSON.stringify(source.ledger),expectedTitle:source.title});record=put(value.record);}return record;},
    async invite(id,reset=false){const value=await request(id+'/invite',{reset});await refresh();return value;},
    async lookup(code){return request('lookup',{code});},
    async join(code,personId){const value=await request('join',{code,personId});return put(value.record);},
    writeLedger(id,ledger,expected){return update(id,{ledger},expected);},
    linkLedger(id,sourceRoute){const r=records.find(r=>r.id===id);return update(id,{sourceRoute},r.title,'title');},
    renameLedger(id,title,expected){return update(id,{title},expected,'title');},
    async close(id,title){requireAccount();if(pending.has(id))throw new Error('这个账本还有修改等待同步，同步完成后再关闭');const r=records.find(r=>r.id===id);const value=await request(id+'/close',{baseRevision:r.shared.revision,title});put(value.record);},
  };
  window.addEventListener('online',()=>{if(user)refresh().catch(()=>{});});
  setInterval(()=>{if(user&&document.visibilityState==='visible')refresh().catch(()=>{});},30000);
})();
