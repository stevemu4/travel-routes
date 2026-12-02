import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const source=await readFile(new URL('../assets/motion-core.js',import.meta.url),'utf8');

test('a panel change is immediate, an undo survives status updates and only its own field error clears',async()=>{
  const dom=new JSDOM('<div id="panel"></div><input id="field" aria-describedby="hint"><small id="hint">日期</small><p role="alert">同步失败</p>',{runScripts:'outside-only'});
  const w=dom.window,document=w.document;
  try {
    w.eval(source);
    if(document.readyState==='loading')await new Promise(resolve=>document.addEventListener('DOMContentLoaded',resolve,{once:true}));
    const motion=w.TravelMotion, panel=document.querySelector('#panel'), field=document.querySelector('#field');
    assert.equal(motion.swapPanel(panel,()=>{panel.textContent='新的行程';return 2;}),2);
    assert.equal(panel.textContent,'新的行程');
    let commits=0,finish;
    const pending=motion.removeItem(panel,()=>{commits++;return new Promise(resolve=>{finish=resolve;});});
    motion.removeItem(panel,()=>commits++);assert.equal(commits,1);finish();await pending;
    const undos=[];motion.showUndoToast('删除甲',()=>undos.push('甲'));motion.showUndoToast('删除乙',()=>undos.push('乙'));motion.showUndoToast('已联网');
    assert.equal(document.querySelectorAll('.tr-undo button').length,1);
    document.querySelector('.tr-undo button').click();document.querySelector('.tr-undo button').click();
    assert.deepEqual(undos,['乙','甲']);assert.equal(document.querySelectorAll('.tr-undo').length,1);
    motion.invalid(field,'请补全日期');assert.match(field.getAttribute('aria-describedby'),/^hint travel-field-hint-/);
    field.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.equal(field.getAttribute('aria-describedby'),'hint');assert.equal(document.querySelector('.tr-validation'),null);
    assert.equal(document.querySelector('[role=alert]').textContent,'同步失败');
  } finally {w.close();}
});

test('large list reorder commits once without measuring or animating every row',()=>{
  const dom=new JSDOM('<ul></ul>',{runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,list=w.document.querySelector('ul');
  try{
    w.eval(source);
    list.innerHTML='<li></li>'.repeat(1000);
    w.HTMLElement.prototype.animate=()=>assert.fail('large list started per-row animations');
    w.HTMLElement.prototype.getBoundingClientRect=()=>assert.fail('large list measured a row');
    const before=list.lastElementChild;let writes=0;
    w.TravelMotion.flipList(list.children,()=>{list.prepend(before);writes++;});
    assert.equal(writes,1);assert.equal(list.firstElementChild,before);
  }finally{w.close();}
});
