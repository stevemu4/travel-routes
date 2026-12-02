/* Reference rates only autofill explicitly new expenses whose rate has not been edited. */
(() => {
  const KEY='travel-fx-rates:v1',DAY=86400000;
  let rates=null,loading=null;
  try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved?.rates&&Number.isFinite(Date.parse(saved.fetchedAt))&&Date.now()-Date.parse(saved.fetchedAt)<7*DAY)rates=saved;}catch{}
  function load(){
    if(rates&&Date.now()-Date.parse(rates.fetchedAt)<DAY)return Promise.resolve(rates);
    if(navigator.onLine===false)return Promise.resolve(rates);
    loading||=fetch('/api/rates',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)}).then(async response=>{
      const data=await response.json();
      if(!response.ok||!data.rates||typeof data.date!=='string')throw new Error('unavailable');
      rates={date:data.date,rates:data.rates,source:data.source||'',fetchedAt:data.fetchedAt||new Date().toISOString(),stale:!!data.stale};
      try{localStorage.setItem(KEY,JSON.stringify(rates));}catch{}
      return rates;
    }).catch(()=>rates).finally(()=>{loading=null;});return loading;
  }
  const format=micros=>(micros/1000000).toFixed(6).replace(/0+$/,'').replace(/\.$/,'');
  let known=null,serial=0;
  function bind(){
    const currency=document.getElementById('ex-entry-currency'),rate=document.getElementById('ex-entry-rate'),box=document.getElementById('ex-fx');
    if(currency===known)return;known=currency;serial++;
    if(!currency||!rate||!box)return;
    let touched=false,applying=false;
    const eligible=rate.dataset.fxEligible==='true';
    rate.addEventListener('input',()=>{if(!applying)touched=true;});
    rate.addEventListener('change',()=>{if(!applying)touched=true;});
    let hint=document.getElementById('ex-fx-hint');
    if(!hint){hint=document.createElement('p');hint.id='ex-fx-hint';hint.className='ex-muted';box.append(hint);}
    function fill(value){
      applying=true;
      try{rate.value=value;rate.dispatchEvent(new CustomEvent('input',{bubbles:true,detail:{referenceRate:true}}));rate.dispatchEvent(new Event('change',{bubbles:true}));}
      finally{applying=false;}
    }
    function apply(){
      const run=++serial,code=currency.value;
      if(code==='CNY'){hint.textContent='';return;}
      load().then(data=>{
        if(run!==serial||document.getElementById('ex-entry-currency')!==currency||currency.value!==code)return;
        const micros=data?.rates?.[code];
        if(!Number.isSafeInteger(micros)||micros<=0){hint.textContent='暂时取不到此币种的参考汇率，请手动填写。';return;}
        const value=format(micros);
        if(eligible&&!touched&&!document.getElementById('ex-entry-actual')?.value.trim())fill(value);
        hint.replaceChildren();
        hint.append('参考：1 '+code+' ≈ ¥'+value+'（ECB '+data.date+(data.stale?'，上次结果':'')+'）。以账单实际汇率为准。 ');
        if(rate.value.trim()!==value){
          const button=document.createElement('button');button.type='button';button.className='ex-link';button.textContent='填入参考汇率';
          button.addEventListener('click',()=>{touched=true;fill(value);apply();});hint.append(button);
        }
      });
    }
    currency.addEventListener('change',()=>{
      serial++; touched=false;
      // Let the editor's bubbling handler reset the currency fields before filling them.
      queueMicrotask(apply);
    });
    apply();
  }
  const scope = document.getElementById('ex-form-content');
  const observer = new MutationObserver(() => {
    if (!scope?.isConnected || !window.document) { observer.disconnect(); return; }
    bind();
  });
  function observe() { if (scope) observer.observe(scope,{childList:true,subtree:true}); }
  observe();
  window.addEventListener('pagehide', () => { observer.disconnect(); serial++; });
  window.addEventListener('pageshow', observe);
  bind();
})();
