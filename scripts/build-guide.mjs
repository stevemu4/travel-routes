import {readFile, writeFile, mkdir} from 'node:fs/promises';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
// The source is a user-supplied guide. Escape raw HTML and only allow HTTPS links.
export function renderGuide(markdown) {
 const inline=s=>esc(s).replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noreferrer">$1</a>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
 const lines=markdown.split(/\r?\n/),html=[],toc=[];let i=0;
 while(i<lines.length){
  const line=lines[i];if(!line.trim()){i++;continue;}
  const heading=line.match(/^(#{1,3}) (.+)$/);
  if(heading){const level=heading[1].length,id='section-'+i;html.push(level===1?`<p class="source-title" id="${id}">${inline(heading[2])}</p>`:`<h${level} id="${id}">${inline(heading[2])}</h${level}>`);if(level===2)toc.push(`<a href="#${id}">${inline(heading[2])}</a>`);i++;continue;}
  if(line.startsWith('|')&&/^\|[\s:|\-]+\|$/.test(lines[i+1]||'')){
   const cells=s=>s.trim().replace(/^\||\|$/g,'').split('|').map(x=>inline(x.trim()));
   const headers=cells(line);
   html.push('<div class="table-scroll"><table role="table"><thead role="rowgroup"><tr role="row">'+headers.map(x=>'<th role="columnheader" scope="col">'+x+'</th>').join('')+'</tr></thead><tbody role="rowgroup">');i+=2;
   while(i<lines.length&&lines[i].startsWith('|'))html.push('<tr role="row">'+cells(lines[i++]).map((x,column)=>'<td role="cell"><span class="cell-label" aria-hidden="true">'+(headers[column]||'')+'</span><div class="cell-value">'+x+'</div></td>').join('')+'</tr>');
   html.push('</tbody></table></div>');continue;
  }
  if(line.startsWith('> ')){const rows=[];while((lines[i]||'').startsWith('> '))rows.push(inline(lines[i++].slice(2)));html.push('<blockquote>'+rows.join('<br>')+'</blockquote>');continue;}
  const list=line.match(/^(- |\d+\. )/);
  if(list){const ordered=list[0]!=='- ',tag=ordered?'ol':'ul',pattern=ordered?/^\d+\. /:/^- /;html.push('<'+tag+'>');while(pattern.test(lines[i]||''))html.push('<li>'+inline(lines[i++].replace(pattern,''))+'</li>');html.push('</'+tag+'>');continue;}
  const rows=[];while(i<lines.length&&lines[i].trim()&&!/^(#{1,3} |\| |> |- |\d+\. )/.test(lines[i]))rows.push(inline(lines[i++]));
  if(rows.length)html.push('<p>'+rows.join(' ')+'</p>');else html.push('<p>'+inline(lines[i++])+'</p>');
 }
 return {body:html.join('\n'),toc:toc.join('')};
}
export async function buildFaroeGuide(output){
 const source=await readFile(new URL('../data/faroe-guide.md',import.meta.url),'utf8'),{body,toc}=renderGuide(source);
 const photos=JSON.parse(await readFile(new URL('../data/faroe-photos.json',import.meta.url),'utf8'));
 const gallery=photos.map(p=>`<figure><img src="${esc(p.image)}" alt="${esc(p.alt)}" loading="lazy" width="1280" height="853"><figcaption><strong>${esc(p.label)}</strong><a href="${esc(p.source)}" target="_blank" rel="noreferrer">${esc(p.author)}</a> · <a href="${esc(p.licenseUrl)}" target="_blank" rel="noreferrer">${esc(p.license)}</a></figcaption></figure>`).join('');
 const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>法罗群岛＋哥本哈根 · 完整攻略</title><link rel="icon" href="/assets/favicon.png"><link rel="stylesheet" href="/assets/faroe-guide.css"><link rel="stylesheet" href="/assets/motion-tokens.css"><script src="/assets/motion-core.js" defer></script></head><body><header class="guide-header"><a href="/faroe/">← 每日行程与地图</a><a href="/">旅行站</a></header><main><div class="guide-intro"><span>FAROE ISLANDS / COPENHAGEN</span><h1>法罗群岛＋哥本哈根<br><span>完整攻略</span></h1><p class="guide-meta"><span>2027.06.05—06.13</span><span>4 人同行</span><span>9 天 · 7 晚</span></p><a class="start-reading" href="#guide-content">开始阅读攻略 ↓</a><img src="/assets/faroe/kallur.jpg" alt="Kallur灯塔与Kalsoy岛北端山脊" width="1280" height="853"><p class="credit">摄影 Ekrem Canli · <a href="/assets/photo-credits.html#faroe">CC BY-SA 4.0 · 图片来源与许可</a></p></div><details class="guide-note"><summary>行程草案 · 待预订，出发前请核对</summary><p>下面完整保留你提供的2026年11月4日修订稿。航班、船班、票价、开放和证件规则沿用原稿的核查记录，本次入站未重新核验；2027年安排以实际预订和官方最新规则为准。照片为景点实景参考，不代表出行时的天气、季节或开放状态。</p></details><details class="gallery"><summary>沿途景点 · ${photos.length} 张实景照片</summary><div class="photo-grid">${gallery}</div></details><nav id="guide-menu" class="guide-menu" aria-label="攻略目录"><details open><summary>攻略目录 <span>按主题快速查找</span></summary><div class="toc-links">${toc}</div></details></nav><article id="guide-content" aria-label="完整攻略正文">${body}</article><a class="back-to-menu" href="#guide-menu" aria-label="返回攻略目录">↑ 目录</a><footer><a href="/faroe/">返回每日行程与地图 →</a><a href="/assets/photo-credits.html#faroe">全部图片来源与许可</a></footer></main></body></html>`;
 await mkdir(new URL('faroe/guide/',output),{recursive:true});await writeFile(new URL('faroe/guide/index.html',output),html);
}
