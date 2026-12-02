/* Shared interaction primitives. The final DOM and data state never depend on a timer. */
(() => {
  const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = () => Boolean(motionPreference?.matches);
  const animations = new WeakMap();
  const running = new Set();
  const numbers = new WeakMap();
  const listMoves = new WeakMap();
  let timing;
  function motion() {
    if (!timing) {
      const css = getComputedStyle(document.documentElement);
      const duration = (name, fallback) => parseFloat(css.getPropertyValue('--motion-' + name)) || fallback;
      timing = {
        fast:duration('fast',100), control:duration('control',170), panel:duration('panel',270),
        ease:css.getPropertyValue('--ease-spring').trim() || 'ease-out',
        exit:css.getPropertyValue('--ease-exit').trim() || 'ease-in'
      };
    }
    return timing;
  }
  motionPreference?.addEventListener?.('change', () => {
    if (reduced()) for (const effect of running) effect.finish();
  });
  function animate(node, frames, duration, options = {}) {
    if (!node) return;
    animations.get(node)?.cancel();
    if (reduced() || !node.animate || document.hidden) return;
    const effect = node.animate(frames, {duration:duration ?? motion().control, easing:motion().ease, ...options});
    animations.set(node,effect);
    running.add(effect);
    const release = () => {
      running.delete(effect);
      if (animations.get(node) === effect) animations.delete(node);
    };
    effect.finished.then(release,release);
    return effect;
  }
  function safeScrollIntoView(node, options = {}) {
    node?.scrollIntoView?.({...options, behavior:reduced() ? 'instant' : 'smooth'});
  }
  function animateNumber(node, value, format = String) {
    if (!node) return;
    const label = format(value), previous = numbers.get(node);
    numbers.set(node,label);
    // Keep the readable total and a slider's value exact, even during repeated input.
    if (node.textContent !== label) node.textContent = label;
    if (previous !== undefined && label !== previous && !animations.has(node)) {
      animate(node,[{opacity:.72},{opacity:1}],motion().fast);
    }
  }
  function flipList(nodes, change) {
    const list = Array.from(nodes);
    // Large, freshly rebuilt lists land immediately; never force layout for every row in them.
    if (list.length > 80 || reduced() || document.hidden || !list[0]?.animate) return change();
    const before = list.map(node => node.getBoundingClientRect());
    for (const node of list) {
      listMoves.get(node)?.cancel();
      listMoves.delete(node);
    }
    const result = change();
    const height = window.innerHeight || document.documentElement.clientHeight;
    const visible = rect => rect.bottom > 0 && rect.top < height;
    const moves = new Map();
    list.forEach((node,index) => {
      if (!node.isConnected) return;
      const after = node.getBoundingClientRect(), start = before[index];
      if (!visible(start) && !visible(after)) return;
      moves.set(node,{x:start.left-after.left,y:start.top-after.top});
    });
    for (const [node, move] of moves) {
      let parent = node.parentElement;
      while (parent && !moves.has(parent)) parent = parent.parentElement;
      const ancestor = moves.get(parent);
      const dx = move.x - (ancestor?.x || 0), dy = move.y - (ancestor?.y || 0);
      if (Math.abs(dx) < .5 && Math.abs(dy) < .5 || Math.abs(dy) > height) continue;
      const effect = animate(node,[{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'none'}],motion().panel);
      if (effect) listMoves.set(node,effect);
    }
    return result;
  }
  function createDelayedLoader(show,hide,delay=180) {
    let timer;
    return {start(){clearTimeout(timer);timer=setTimeout(show,delay);},stop(){clearTimeout(timer);hide();}};
  }
  const notices = new Map();
  const previousUndos = [];
  function showUndoToast(text, undo) {
    const kind = undo ? 'undo' : 'status';
    const current = notices.get(kind);
    // Keep a single visible action, with earlier undo actions available in reverse order.
    if (undo && current?.entry) {
      while (previousUndos.length && previousUndos[0].until <= Date.now()) previousUndos.shift();
      previousUndos.push(current.entry);
    }
    current?.();
    function restorePrevious() {
      if (!undo || notices.has('undo')) return;
      while (previousUndos.length) {
        const previous = previousUndos.pop();
        if (previous.until > Date.now()) return showUndoToast(previous.text,previous.undo);
      }
    }
    const host = document.activeElement?.closest('dialog[open]') || document.body;
    let stack = host.querySelector(':scope > .tr-notices');
    if (!stack) {
      stack = document.createElement('div'); stack.className = 'tr-notices'; host.append(stack);
    }
    const toast = document.createElement('div');
    toast.className = 'tr-undo'; toast.setAttribute('role','status');
    toast.append(document.createTextNode(text));
    let timer, done = false;
    function dismiss() {
      if (done) return;
      done = true; clearTimeout(timer);
      toast.remove();
      if (!stack.childElementCount) stack.remove();
      if (notices.get(kind) === dismiss) notices.delete(kind);
    }
    function expire() {
      clearTimeout(timer);
      if (toast.contains(document.activeElement) || toast.matches(':hover')) return;
      timer = setTimeout(() => {
        const effect = animate(toast,[{opacity:1},{opacity:0}],motion().fast);
        const finish = () => {dismiss();restorePrevious();};
        if (effect) effect.finished.then(finish,()=>{});
        else finish();
      }, undo ? 7000 : 4500);
    }
    function pause() {clearTimeout(timer); animations.get(toast)?.cancel();}
    if (undo) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = '撤销';
      button.onclick = () => {
        const focused = document.activeElement === button;
        dismiss(); undo();
        const previous = restorePrevious();
        if (focused && previous) previous.querySelector('button').focus({preventScroll:true});
      };
      dismiss.entry = {text,undo,until:Date.now()+7000};
      toast.append(button);
    }
    stack.append(toast); notices.set(kind,dismiss);
    toast.onpointerenter = toast.onfocusin = pause;
    toast.onpointerleave = toast.onfocusout = () => queueMicrotask(expire);
    enter(toast,4); expire();
    return toast;
  }
  function bindSheetDrag(dialog) {
    if (dialog.querySelector(':scope > .tr-sheet-handle')) return;
    const handle = document.createElement('button');
    handle.className = 'tr-sheet-handle'; handle.type = 'button'; handle.tabIndex = -1;
    handle.setAttribute('aria-label','关闭弹窗'); dialog.prepend(handle);
    // Calendar markup can be replaced while open. Rebind the handle without duplicating dialog listeners.
    if (dialog.dataset.dragBound) return;
    dialog.dataset.dragBound = 'true';
    let drag, skipClick = false;
    const grip = '.tr-sheet-handle,.ex-dialog-head,.calendar-heading,.trip-share-head,form>header';
    function requestClose() {
      if (dialog.requestClose) dialog.requestClose();
      else if (dialog.dispatchEvent(new Event('cancel',{cancelable:true}))) dialog.close();
    }
    dialog.addEventListener('click', event => {
      if (!event.target.closest('.tr-sheet-handle')) return;
      if (!skipClick) requestClose();
    });
    dialog.addEventListener('pointerdown', event => {
      if (drag || !event.isPrimary || event.button !== 0 || !window.matchMedia('(max-width:640px)').matches) return;
      const surface = event.target.closest(grip);
      if (!surface || !dialog.contains(surface) || event.target.closest('button:not(.tr-sheet-handle),a,input,select,textarea')) return;
      const offset = parseFloat(getComputedStyle(dialog).translate.split(' ')[1]) || 0;
      drag = {id:event.pointerId, y:event.clientY, offset, delta:0, time:event.timeStamp, height:dialog.offsetHeight, surface};
      surface.setPointerCapture(event.pointerId);
      dialog.dataset.trDragging = '';
      dialog.style.translate = '0 '+offset+'px';
    });
    dialog.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      drag.delta = Math.max(0,event.clientY-drag.y);
      dialog.style.translate = '0 '+(drag.offset+drag.delta)+'px';
    });
    const end = event => {
      if (!drag || drag.id !== event.pointerId) return;
      const {id,delta,time,height,surface} = drag;
      drag = null;
      if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
      skipClick = delta > 3; setTimeout(() => {skipClick=false;},0);
      const close = event.type === 'pointerup' && (delta > Math.min(110,height*.28) || (delta>24 && delta/Math.max(1,event.timeStamp-time)>.6));
      delete dialog.dataset.trDragging;
      if (close) requestClose();
      if (!dialog.open) dialog.style.setProperty('--tr-drop',delta+24+'px');
      dialog.style.removeProperty('translate');
    };
    dialog.addEventListener('pointerup',end);
    dialog.addEventListener('pointercancel',end);
    dialog.addEventListener('lostpointercapture',end);
    dialog.addEventListener('close',() => {
      if (dialog.open) return;
      drag = null;
      delete dialog.dataset.trDragging; dialog.style.removeProperty('translate');
    });
  }
  // Match business rows by stable ID. Keep user-owned focus, disclosure and scroll state.
  function patchMarkup(host, html) {
    const template=document.createElement('template');
    template.innerHTML=html;
    const key=node=>node.nodeType===1 && (node.dataset.rowKey || node.dataset.entryId || node.id);
    function update(parent, source) {
      const keyed=new Map(Array.from(parent.children).filter(key).map(node=>[key(node),node]));
      let cursor=parent.firstChild;
      for(const fresh of Array.from(source.childNodes)) {
        const id=key(fresh);
        let node=id?keyed.get(id):cursor;
        if(node && (node.nodeName!==fresh.nodeName || (!id && key(node)))) node=null;
        if(!node){parent.insertBefore(fresh,cursor);continue;}
        if(node!==cursor)parent.insertBefore(node,cursor);
        cursor=node.nextSibling;
        if(node.nodeType!==1){if(node.data!==fresh.data)node.data=fresh.data;continue;}
        for(const attr of Array.from(node.attributes)) {
          if(attr.name==='open' && node.tagName==='DETAILS')continue;
          if(!fresh.hasAttribute(attr.name))node.removeAttribute(attr.name);
        }
        for(const attr of fresh.attributes)if(node.getAttribute(attr.name)!==attr.value)node.setAttribute(attr.name,attr.value);
        if(node.matches('input[type=checkbox],input[type=radio]')) node.checked=fresh.checked;
        if(node.matches('input[type=search]') && node.value!==fresh.value)node.value=fresh.value;
        if(!node.isEqualNode(fresh))update(node,fresh);
      }
      while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
    }
    update(host,template.content);
  }
  let dismissConfirmation;
  function ask(anchor,text,action='确认') {
    dismissConfirmation?.();
    return new Promise(resolve=>{
      const box=document.createElement('div');box.className='tr-confirm';
      box.setAttribute('role','group');box.setAttribute('aria-label','操作确认');
      const copy=document.createElement('p');copy.textContent=text;
      const cancel=document.createElement('button'),accept=document.createElement('button');
      cancel.type=accept.type='button';cancel.textContent='取消';accept.textContent=action;
      accept.dataset.trAccept='';cancel.dataset.trCancel='';
      box.append(copy,cancel,accept);
      (anchor.closest('label') || anchor).after(box);
      enter(box,3);
      const finish=value=>{dismissConfirmation=null;box.remove();if(anchor.isConnected)anchor.focus?.({preventScroll:true});resolve(value);};
      dismissConfirmation=()=>finish(false);
      cancel.onclick=()=>finish(false);accept.onclick=()=>finish(true);
      box.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();finish(false);}};
      cancel.focus();
    });
  }
  window.addEventListener('travel-account-switched',() => {
    dismissConfirmation?.(); previousUndos.length=0;
    for (const dismiss of notices.values()) dismiss();
  });
  function enter(node, distance=8, delay=0) {
    return animate(node,[{opacity:0,transform:'translateY('+distance+'px)'},{opacity:1,transform:'none'}],motion().control,{delay,fill:'backwards'});
  }
  let dayIndicator;
  function switchDay(previous,next,content) {
    if (!previous || !next || previous===next || !next.animate || reduced() || document.hidden) return;
    const start = (dayIndicator || previous).getBoundingClientRect();
    const end = next.getBoundingClientRect();
    if (dayIndicator) {
      animations.get(dayIndicator)?.cancel();
      dayIndicator.remove();
    }
    const indicator = document.createElement('i');
    dayIndicator = indicator; indicator.className = 'tr-day-glow'; indicator.setAttribute('aria-hidden','true');
    next.append(indicator);
    const dx = Math.max(-end.width*2,Math.min(end.width*2,start.left-end.left));
    const effect = animate(indicator,[
      {transform:'translateX('+dx+'px) scaleX('+start.width/Math.max(1,end.width)+')',opacity:.25},
      {transform:'none',opacity:0}
    ],motion().panel);
    const clear = () => {
      indicator.remove();
      if (dayIndicator === indicator) dayIndicator = null;
    };
    effect.finished.then(clear,clear);
    if (!animations.has(content)) animate(content,[{opacity:.75},{opacity:1}],motion().control);
  }
  function swapPanel(node, change) {
    // Filters and tabs must update before the caller restores focus or handles the next input.
    const result = change();
    if (node && !animations.has(node)) animate(node,[{opacity:.75},{opacity:1}], motion().fast);
    return result;
  }
  const removals = new WeakSet();
  function removeItem(node,commit) {
    if (!node) return commit();
    if (removals.has(node)) return;
    removals.add(node);
    // Persist the user's decision even if the page backgrounds before the next animation frame.
    try {
      const result = commit();
      if (result && typeof result.then === 'function') {
        if (node.isConnected) animate(node,[{opacity:.7},{opacity:1}],motion().fast);
        return Promise.resolve(result).finally(() => removals.delete(node));
      }
      removals.delete(node);
      return result;
    } catch (error) {
      removals.delete(node);
      throw error;
    }
  }
  const completions = new WeakMap();
  function completed(button) {
    if (!button?.isConnected) return;
    clearTimeout(completions.get(button));
    button.classList.add('tr-complete');
    completions.set(button,setTimeout(() => {
      button.classList.remove('tr-complete');
      completions.delete(button);
    },800));
  }
  const fieldHints = new WeakMap();
  let hintId = 0;
  function invalid(field,message) {
    if (!field) return;
    field.setAttribute('aria-invalid','true');
    let hint = fieldHints.get(field);
    if (!hint?.isConnected) {
      hint = document.createElement('small'); hint.className = 'tr-validation';
      hint.id = 'travel-field-hint-' + (++hintId);
      field.after(hint); fieldHints.set(field,hint);
      const refs = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      field.setAttribute('aria-describedby',[...refs,hint.id].join(' '));
      enter(hint,2);
    }
    hint.textContent = message;
  }
  function installSurfaceFeedback() {
    const sheet = '#ex-dialog,#memo-dialog,#trip-share,#travel-calendar';
    function prepareSheet(dialog) {
      if (!dialog.matches?.(sheet)) return;
      dialog.style.removeProperty('--tr-drop');
      bindSheetDrag(dialog);
    }
    // Native dialogs retain immediate close, Escape, returnValue and focus restoration.
    document.addEventListener('beforetoggle',e => {
      if (e.newState === 'open' && e.target.tagName === 'DIALOG') prepareSheet(e.target);
    },true);
    if (!('onbeforetoggle' in document.createElement('dialog'))) {
      const observer = new MutationObserver(records => records.forEach(({target}) => {
        if (target.tagName === 'DIALOG' && target.open) prepareSheet(target);
      }));
      observer.observe(document.body,{attributes:true,attributeFilter:['open'],subtree:true});
    }
    document.querySelectorAll('dialog[open]').forEach(prepareSheet);
    document.addEventListener('invalid',e => invalid(e.target,e.target.validationMessage),true);
    document.addEventListener('input',e => {
      const field = e.target, hint = fieldHints.get(field);
      if (!hint) return;
      field.removeAttribute('aria-invalid');
      const refs = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== hint.id);
      if (refs.length) field.setAttribute('aria-describedby',refs.join(' '));
      else field.removeAttribute('aria-describedby');
      hint.remove(); fieldHints.delete(field);
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installSurfaceFeedback,{once:true});
  else installSurfaceFeedback();
  window.TravelMotion={swapPanel,completed,invalid,enter,switchDay,removeItem,ask,patchMarkup,prefersReducedMotion:reduced,safeScrollIntoView,animateNumber,flipList,bindSheetDrag,showUndoToast,createDelayedLoader,animate};
})();
