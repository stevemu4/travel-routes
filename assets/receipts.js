/* Local-only receipts. No image, thumbnail, or presence flag is written to the ledger or cloud. */
(() => {
  'use strict';
  let opening;
  function database(){if(!window.indexedDB)return Promise.reject(new Error('此浏览器无法保存本机小票；账目不受影响'));
    return opening ||= new Promise((resolve,reject)=>{const request=indexedDB.open('travel-local-receipts-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('receipts');request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();opening=null;};resolve(request.result);};request.onerror=()=>{opening=null;reject(request.error);};request.onblocked=()=>{opening=null;reject(new Error('请关闭旧页面后重试保存小票'));};});}
  async function transaction(mode,operation){const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('receipts',mode);let result;try{const request=operation(tx.objectStore('receipts'));request.onsuccess=()=>{result=request.result;};}catch(e){tx.abort();reject(e);return;}tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('小票保存被中断'));});}
  const key=(scope,id)=>JSON.stringify([scope,id]);
  const get=(scope,id)=>transaction('readonly',store=>store.get(key(scope,id)));
  const put=(scope,id,blob)=>transaction('readwrite',store=>store.put(blob,key(scope,id)));
  const remove=(scope,id)=>transaction('readwrite',store=>store.delete(key(scope,id)));
  async function list(scope){const keys=await transaction('readonly',store=>store.getAllKeys());return keys.map(k=>{try{return JSON.parse(k);}catch{return []}}).filter(k=>k[0]===scope).map(k=>k[1]);}
  async function compress(file){if(!file||!/^image\//.test(file.type))throw new Error('请选择一张图片');
    const url=URL.createObjectURL(file);try{const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('图片无法读取，请选择 JPEG 或 PNG'));img.src=url;});const ratio=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));const context=canvas.getContext('2d');if(!context)throw new Error('此浏览器无法压缩小票');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('小票压缩失败')),'image/jpeg',0.7));}finally{URL.revokeObjectURL(url);}}
  function errorText(error){return error?.name==='QuotaExceededError'?'本机存储空间已满，小票未保存；账目已保存，可清理空间后补传小票':(error?.message||'本机小票保存失败')+'；账目不受影响';}
  window.TravelReceipts={get,put,remove,list,compress,errorText};
})();
