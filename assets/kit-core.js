/* Shared browser/server rules for the travel kit: checklist, private stay notes, private contacts and visits.
   Every item carries its own updatedAt, so two offline devices merge per item (last writer wins) and
   deletions travel as tombstones. Nothing here is ever rendered into public pages at build time. */
(function (scope) {
  'use strict';
  const LIMITS = { checklist: 300, pack: 200, contacts: 60, visits: 400 };
  const MAX_BYTES = 300 * 1024;
  const fail = message => { throw new Error(message); };
  const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
  const text = (value, max, required) => typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0);
  const stamp = value => Number.isSafeInteger(value) && value > 0 && value < 8640000000000000;
  const date = value => value === '' || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')));
  const stopKey = value => value === 'general' || (typeof value === 'string' && /^(?:d\d{1,2}s\d{1,2}|stop-[a-z0-9-]{1,80})$/.test(value));
  const only = (item, keys) => Object.keys(item).every(key => keys.includes(key));

  const rules = {
    checklist: item => only(item, ['id', 'text', 'kind', 'owner', 'due', 'done', 'updatedAt', 'deleted'])
      && text(item.text, 200, true) && ['task', 'item'].includes(item.kind) && text(item.owner, 40) && date(item.due) && typeof item.done === 'boolean',
    pack: item => only(item, ['id', 'stopKey', 'title', 'body', 'updatedAt', 'deleted'])
      && stopKey(item.stopKey) && text(item.title, 80, true) && text(item.body, 2000),
    contacts: item => only(item, ['id', 'label', 'value', 'updatedAt', 'deleted'])
      && text(item.label, 80, true) && text(item.value, 200, true),
    visits: item => only(item, ['id', 'at', 'note', 'by', 'updatedAt', 'deleted'])
      && /^(?:d\d{1,2}s\d{1,2}|stop-[a-z0-9-]{1,80})$/.test(item.id) && typeof item.at === 'string' && item.at.length <= 40 && Number.isFinite(Date.parse(item.at)) && text(item.note, 200) && text(item.by, 40),
  };

  function blank() { return { schema: 1, checklist: [], pack: [], contacts: [], visits: [] }; }

  function validate(kit) {
    if (!kit || typeof kit !== 'object' || Array.isArray(kit) || kit.schema !== 1 || !only(kit, ['schema', ...Object.keys(LIMITS)])) fail('同行空间资料格式不正确');
    for (const [name, max] of Object.entries(LIMITS)) {
      const list = kit[name];
      if (!Array.isArray(list) || list.length > max) fail('同行空间条目数量超出范围');
      const seen = new Set();
      for (const item of list) {
        if (!item || typeof item !== 'object' || !id(item.id) || seen.has(item.id) || !stamp(item.updatedAt) || (item.deleted !== undefined && item.deleted !== true) || !rules[name](item)) fail('同行空间里有一项内容不正确');
        seen.add(item.id);
      }
    }
    if (JSON.stringify(kit).length > MAX_BYTES) fail('同行空间内容过多，请删减较长的备注');
    return true;
  }
  const valid = kit => { try { return validate(kit); } catch { return false; } };

  // Per-item last-writer-wins. A tie keeps `b` (the server copy), which makes repeated merges converge.
  function merge(a, b) {
    const result = blank();
    for (const name of Object.keys(LIMITS)) {
      const items = new Map();
      for (const item of [...(a && a[name] || []), ...(b && b[name] || [])]) {
        const existing = items.get(item.id);
        if (!existing || item.updatedAt >= existing.updatedAt) items.set(item.id, item);
      }
      result[name] = [...items.values()].sort((x, y) => x.id < y.id ? -1 : x.id > y.id ? 1 : 0).map(item => JSON.parse(JSON.stringify(item)));
    }
    return result;
  }
  const canonical = kit => JSON.stringify(merge(kit, null));
  const same = (a, b) => canonical(a) === canonical(b);
  const live = list => (list || []).filter(item => !item.deleted);

  // Tombstones older than 90 days are dropped once every device has had time to sync.
  function compact(kit, now) {
    const next = merge(kit, null);
    for (const name of Object.keys(LIMITS)) next[name] = next[name].filter(item => !item.deleted || now - item.updatedAt < 90 * 86400000);
    return next;
  }

  const api = { LIMITS, MAX_BYTES, blank, validate, valid, merge, same, live, compact };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else scope.TravelKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
