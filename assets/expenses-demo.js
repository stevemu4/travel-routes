(() => {
  'use strict';
  if (!document.body.hasAttribute('data-expenses-demo')) return;
  const bridge = window.travelSyncBridge, core = window.TravelExpenses;
  // This page uses a separate local storage namespace and never loads cloud auth/sync.
  if (!bridge.getRecords().length) {
    const id = bridge.createLedger('冰岛旅行 · 示例账本', 'iceland');
    const record = bridge.getRecords().find(r => r.id === id);
    const ledger = core.blank();
    ledger.people = [{id:'self',name:'我'},{id:'demo-a',name:'同行 A'},{id:'demo-b',name:'同行 B'},{id:'demo-c',name:'同行 C'}];
    ledger.people.forEach((p,i)=>p.budgetCents=[400000,350000,450000,300000][i]);
    ledger.budgetCents = 1500000;
    ledger.personalBudgetCents = 400000;
    const people = ledger.people.map(p => p.id);
    const bills = [
      ['机票','交通','2026-09-22',null,'CNY',160000,1000000,'self',people],
      ['机票','交通/加油','2026-09-23',null,'CNY',90000,1000000,'demo-a',people],
      ['酒店住宿','住宿','2026-10-02','2026-10-04','CNY',240000,1000000,'self',people],
      ['租车','交通/加油','2026-10-02','2026-10-08','CNY',420000,1000000,'demo-a',people],
      ['四人晚餐','餐饮','2026-10-03',null,'ISK',16000,52000,'self',people],
      ['超市补给','超市','2026-10-04',null,'ISK',8000,52000,'demo-b',people],
      ['停车','交通/加油','2026-10-04',null,'ISK',1200,52000,'demo-c',people],
      ['冰川徒步','门票活动','2026-10-05',null,'CNY',156000,1000000,'demo-a',['self','demo-a']],
      ['加油','交通/加油','2026-10-06',null,'ISK',12000,52000,'self',people],
      ['我的咖啡','餐饮','2026-10-06',null,'CNY',3800,1000000,'self',['self']]
    ];
    bills.forEach(([title,category,date,dateEnd,currency,amountMinor,rateMicros,payerId,participants],i) => {
      const baseCents = core.converted(amountMinor,currency,rateMicros);
      ledger.entries.push({id:'demo-bill-'+i,type:'expense',status:'paid',title,category,date,...(dateEnd?{dateEnd}:{}),currency,amountMinor,rateMicros,baseCents,baseMode:'rate',payerId,payer:payerId,payers:[{member:payerId,amount:baseCents}],participants,splitMode:'equal',shares:core.equalShares(baseCents,participants),day:null,note:'示例费用，可随意修改或删除。汇率仅作演示。',createdAt:date+'T10:00:00.000Z'});
    });
    bridge.writeLedger(id,ledger,JSON.stringify(record.ledger));
  }
  const url = new URL(location.href);
  if (!url.searchParams.has('trip') && !url.searchParams.has('record')) {
    url.searchParams.set('trip','iceland');
    history.replaceState(null,'',url);
  }
})();
