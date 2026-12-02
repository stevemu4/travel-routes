/* Three-way merge for one shared ledger: base = last copy the server confirmed, local = this device,
   remote = the server now. Used to replay edits made without a connection.

   Money rules: an entry is never duplicated and never blended field-by-field. When both sides changed
   the same entry differently the server copy wins and the local version is reported, so a person decides.
   If the merged result breaks a ledger rule (for example refunds exceeding an expense that someone else
   reduced), local additions are replayed one at a time on top of the server copy and the ones that no
   longer fit are reported instead of saved. */
(function (scope) {
  'use strict';
  const copy = value => JSON.parse(JSON.stringify(value));
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const same = (a, b) => JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));

  function mergeList(base, local, remote, label, conflicts, kind) {
    const b = new Map((base || []).map(item => [item.id, item])), l = new Map((local || []).map(item => [item.id, item])), r = new Map((remote || []).map(item => [item.id, item]));
    const order = [...(remote || []).map(item => item.id), ...(local || []).map(item => item.id).filter(id => !r.has(id))], result = [];
    for (const id of order) {
      const before = b.get(id), here = l.get(id), there = r.get(id);
      if (same(here, there)) { if (here) result.push(copy(here)); continue; }
      if (same(here, before)) { if (there) result.push(copy(there)); continue; }      // only the server changed it
      if (same(there, before)) { if (here) result.push(copy(here)); continue; }        // only this device changed it
      if (there) result.push(copy(there));
      conflicts.push({ kind, id, title: label(here || there), reason: there ? '同行人也修改了这一条，已保留对方的版本' : '同行人已移除这一条', local: here ? copy(here) : null });
    }
    // Present locally and in base, absent remotely, unchanged locally: the server removed it. Already excluded above.
    return result;
  }
  const scalar = (base, local, remote) => same(local, base) ? remote : local;

  function merge(base, localInput, remote, validate) {
    const conflicts = [], local = copy(localInput);
    const entryLabel = entry => entry?.title || '未命名账目', transferLabel = () => '结算转账';
    const merged = { ...copy(remote),
      people: mergeList(base.people, local.people, remote.people, person => person?.name || '同行人', conflicts, 'person'),
      entries: mergeList(base.entries, local.entries, remote.entries, entryLabel, conflicts, 'entry'),
      transfers: mergeList(base.transfers, local.transfers, remote.transfers, transferLabel, conflicts, 'transfer'),
      budgetCents: scalar(base.budgetCents, local.budgetCents, remote.budgetCents),
      // "Who am I" and the personal budget are per-member preferences, so this device's values stand.
      selfId: local.selfId, personalBudgetCents: local.personalBudgetCents };
    const keeperConflict=!same(local.poolKeeperId,base.poolKeeperId)&&!same(remote.poolKeeperId,base.poolKeeperId)&&!same(local.poolKeeperId,remote.poolKeeperId);
    const keeper=keeperConflict?remote.poolKeeperId:scalar(base.poolKeeperId,local.poolKeeperId,remote.poolKeeperId);
    if(keeper!==undefined)merged.poolKeeperId=keeper;else delete merged.poolKeeperId;
    if(keeperConflict){
      conflicts.push({kind:'field',id:'poolKeeperId',title:'公款保管人',local:local.poolKeeperId??null,reason:'双方同时更换了保管人，保留远端；本机交接记录未入账，请核对实际交接'});
      const rejected=new Set(local.transfers.filter(t=>t.poolMove&&!base.transfers.some(b=>b.id===t.id)&&!remote.transfers.some(r=>r.id===t.id)).map(t=>t.id));
      merged.transfers=merged.transfers.filter(t=>!rejected.has(t.id));
      for(const t of local.transfers.filter(t=>rejected.has(t.id)))conflicts.push({kind:'transfer',id:t.id,title:'公款交接',local:copy(t),reason:'保管人同时改变，请核对实际交接后重新记录'});
    }
    if(local.categoryBudgets!==undefined||remote.categoryBudgets!==undefined){merged.categoryBudgets={};for(const key of new Set([...Object.keys(base.categoryBudgets||{}),...Object.keys(local.categoryBudgets||{}),...Object.keys(remote.categoryBudgets||{})])){const value=scalar(base.categoryBudgets?.[key],local.categoryBudgets?.[key],remote.categoryBudgets?.[key]);if(value!==undefined)merged.categoryBudgets[key]=value;}}
    if (local.purposes !== undefined || remote.purposes !== undefined) merged.purposes = mergeList(base.purposes, local.purposes, remote.purposes, purpose => purpose?.title || '用途', conflicts, 'purpose');
    if (!merged.people.some(person => person.id === merged.selfId)) merged.selfId = remote.selfId;
    try { validate(merged); return { ledger: merged, conflicts }; } catch {}

    // Replay the already conflict-resolved target, including scalars, purposes and removals.
    // Retry dependent changes after each successful pass; report every change that still cannot fit.
    let safe = copy(remote), remaining = [];
    for (const [listName, kind, label] of [
      ['people', 'person', item => item?.name || '同行人'], ['entries', 'entry', entryLabel],
      ['transfers', 'transfer', transferLabel], ['purposes', 'purpose', item => item?.title || '用途'],
    ]) {
      const from = new Map((remote[listName] || []).map(item => [item.id, item]));
      const to = new Map((merged[listName] || []).map(item => [item.id, item]));
      for (const id of new Set([...to.keys(), ...from.keys()])) {
        const before = from.get(id), next = to.get(id);
        if (same(before, next)) continue;
        remaining.push({kind, id, title: label(next || before), local: next ? copy(next) : null,
          apply(target) { target[listName] = (target[listName] || []).filter(item => item.id !== id); if (next) target[listName].push(copy(next)); }});
      }
      // An explicitly empty purposes list disables the defaults, unlike an absent field.
      if (listName === 'purposes' && !same(remote.purposes, merged.purposes) && !(remote.purposes || []).length && !(merged.purposes || []).length) {
        remaining.push({kind, id:'purposes', title:'常用用途', local:copy(merged.purposes ?? null), apply(target){if(merged.purposes === undefined)delete target.purposes;else target.purposes=copy(merged.purposes);}});
      }
    }
    for (const [key, title] of [['budgetCents','总预算'],['personalBudgetCents','个人预算'],['selfId','本人身份'],['poolKeeperId','公款保管人'],['categoryBudgets','分类预算']]) {
      if (!same(remote[key], merged[key])) remaining.push({kind:'field', id:key, title, local:copy(merged[key]??null), apply(target){if(merged[key]===undefined)delete target[key];else target[key]=copy(merged[key]);}});
    }
    let progress = true;
    while (progress && remaining.length) {
      progress = false;
      remaining = remaining.filter(operation => {
        const attempt = copy(safe); operation.apply(attempt);
        try { validate(attempt); safe = attempt; progress = true; return false; }
        catch (error) { operation.reason = '与同行人的最新改动冲突：' + error.message; return true; }
      });
    }
    conflicts.push(...remaining.map(({kind,id,title,local,reason})=>({kind,id,title,local,reason})));
    const unique = [...new Map(conflicts.map(item => [item.kind + ':' + item.id, item])).values()];
    validate(safe);
    return { ledger: safe, conflicts: unique };
  }

  const api = { merge, same };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else scope.TravelLedgerMerge = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
