import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

export async function checkLiveModules(origin, request=fetch, pages=['/plan/','/expenses/']) {
  const visited=new Set();
  async function visit(url) {
    if(visited.has(url.href))return;
    assert.equal(url.origin,origin,'Unexpected cross-origin script');
    visited.add(url.href);
    const response=await request(url.href,{cache:'no-store',signal:AbortSignal.timeout(30000)});
    assert.equal(response.status,200,url.href);
    const type=(response.headers.get('content-type')||'').split(';')[0].trim();
    assert.match(type,/^(?:text|application)\/(?:javascript|ecmascript)$/,`Browser rejects script MIME ${type}: ${url.href}`);
    const source=await response.text();
    for(const match of source.matchAll(/\bimport\s+(?:[\w*{},\s]+?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g))await visit(new URL(match[1]||match[2],url));
  }
  for(const path of pages) {
    const page=new URL(path,origin),response=await request(page.href,{cache:'no-store',signal:AbortSignal.timeout(30000)});
    assert.equal(response.status,200,page.href);
    const html=await response.text();
    assert.equal(/cloud-bootstrap\.js\?v=[\w-]+/.test(html),true,'Expected a versioned account bootstrap: '+path);
    for(const match of html.matchAll(/<script[^>]+src="([^"]+)"/g))await visit(new URL(match[1],page));
  }
  return [...visited];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const origin=new URL(process.argv[2]).origin;
  const scripts=await checkLiveModules(origin);
  console.log(JSON.stringify({origin,scripts,verified:'All page scripts and transitive imports have executable JavaScript MIME types'},null,2));
}
