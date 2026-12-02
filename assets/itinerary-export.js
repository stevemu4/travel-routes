/* Minimal OOXML export for the public itinerary. No network, formulas or external dependencies. */
(function(scope){
  'use strict';
  const xml=value=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const enc=new TextEncoder(), ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const weekdays=['周日','周一','周二','周三','周四','周五','周六'];
  function dateOf(trip,day){
    const m=/^(\d{1,2})\/(\d{1,2})\b/.exec(day.d||'');
    if(!m||!Number.isInteger(trip.year))throw new Error('行程日期不完整，请先检查行程。');
    const ms=Date.UTC(trip.year,Number(m[1])-1,Number(m[2])),date=new Date(ms);
    if(date.getUTCFullYear()!==trip.year||date.getUTCMonth()!==Number(m[1])-1||date.getUTCDate()!==Number(m[2]))throw new Error('行程日期无效。');
    return {ms,serial:ms/86400000+25569,iso:date.toISOString().slice(0,10),weekday:weekdays[date.getUTCDay()]};
  }
  function model(trips){
    if(!Array.isArray(trips)||!trips.length)throw new Error('请至少选择一段旅程。');
    const seen=new Set(),days=[];
    for(const trip of trips){
      if(seen.has(trip.slug))continue;seen.add(trip.slug);
      for(const day of trip.days||[])days.push({trip,day,date:dateOf(trip,day)});
    }
    days.sort((a,b)=>a.date.ms-b.date.ms);
    if(!days.length)throw new Error('所选旅程暂无安排。');
    const overview=[],details=[];
    let sequence=0,lastDate='';
    for(const {trip,day,date} of days){
      if(lastDate!==date.iso){sequence++;lastDate=date.iso;}
      const stops=day.s||[],hotel=stops.filter(s=>s.bed).at(-1)?.n||'未标注住宿';
      const transport={driving:'自驾',transit:'公共交通 / 步行',walking:'步行'}[trip.travelMode]||'未标注';
      overview.push([sequence,date.serial,trip.title,day.t,stops.map((s,i)=>`${i+1}. ${s.n}`).join('\n'),transport,hotel]);
      for(const [index,stop] of stops.entries())details.push([date.serial,trip.title,index+1,stop.n,[stop.address,stop.x].filter(Boolean).join(' · '),stop.bed?'住宿':'',day.t]);
    }
    const title=trips.length===1?trips[0].title:'旅行行程单';
    return {title,overview,details,start:days[0].date.iso,end:days.at(-1).date.iso,
      filename:`${title}-${days[0].date.iso}-${days.at(-1).date.iso}.xlsx`.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-')};
  }
  function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
  function join(parts){const result=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){result.set(p,at);at+=p.length;}return result;}
  // ZIP STORE is supported by Excel, keeps export synchronous/offline, and avoids a compression library.
  function zip(files){
    const chunks=[],central=[];let offset=0;
    for(const [name,text] of Object.entries(files)){
      const filename=enc.encode(name),body=enc.encode(text),crc=crc32(body),local=new Uint8Array(30),l=new DataView(local.buffer);
      l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,body.length,true);l.setUint32(22,body.length,true);l.setUint16(26,filename.length,true);
      const entry=new Uint8Array(46),c=new DataView(entry.buffer);
      c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,body.length,true);c.setUint32(24,body.length,true);c.setUint16(28,filename.length,true);c.setUint32(42,offset,true);
      chunks.push(local,filename,body);central.push(entry,filename);offset+=30+filename.length+body.length;
    }
    const directory=join(central),end=new Uint8Array(22),v=new DataView(end.buffer),count=Object.keys(files).length;
    v.setUint32(0,0x06054b50,true);v.setUint16(8,count,true);v.setUint16(10,count,true);v.setUint32(12,directory.length,true);v.setUint32(16,offset,true);
    return join([...chunks,directory,end]);
  }
  const widthOf=text=>Array.from(String(text)).reduce((n,c)=>n+(c.codePointAt(0)>255?2:1),0);
  function rowHeight(values,widths){return Math.max(36,Math.min(409,12+15*Math.max(...values.map((v,i)=>String(v).split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(widthOf(line)/(widths[i]-3))),0)))));}
  function cell(value,col,row,style){
    const ref=String.fromCharCode(65+col)+row;
    return typeof value==='number'?`<c r="${ref}" s="${style}"><v>${value}</v></c>`:`<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  }
  function sheet(title,subtitle,headers,data,widths,dateColumn){
    const cells=(values,row,style)=>values.map((v,i)=>cell(v,i,row,typeof style==='function'?style(i):style)).join('');
    const rows=[`<row r="1" ht="12" customHeight="1"/>`,`<row r="2" ht="28" customHeight="1">${cell(title,0,2,1)}</row>`,`<row r="3" ht="24" customHeight="1">${cell(subtitle,0,3,2)}</row>`,`<row r="4" ht="30" customHeight="1">${cells(headers,4,3)}</row>`,...data.map((values,i)=>`<row r="${i+5}" ht="${rowHeight(values,widths)}" customHeight="1">${cells(values,i+5,c=>c===dateColumn?6+(i%2):4+(i%2))}</row>`)];
    return declaration+`<worksheet xmlns="${ns}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:G${data.length+4}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData><autoFilter ref="A4:G${data.length+4}"/><mergeCells count="2"><mergeCell ref="A2:G2"/><mergeCell ref="A3:G3"/></mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;C第 &amp;P / &amp;N 页</oddFooter></headerFooter></worksheet>`;
  }
  function filesFor(trips){
    const m=model(trips),files={};
    files['[Content_Types].xml']=declaration+`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${[1,2].map(i=>`<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`;
    files['_rels/.rels']=declaration+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    files['xl/workbook.xml']=declaration+`<workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="行程单" sheetId="1" r:id="rId1"/><sheet name="逐站明细" sheetId="2" r:id="rId2"/></sheets><definedNames>${[0,1].map(i=>`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${i?'逐站明细':'行程单'}'!$4:$4</definedName>`).join('')}</definedNames></workbook>`;
    files['xl/_rels/workbook.xml.rels']=declaration+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1,2].map(i=>`<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
    const xf=(font,fill,num=0,align='top')=>`<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="${align}" wrapText="1"/></xf>`;
    files['xl/styles.xml']=declaration+`<styleSheet xmlns="${ns}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd ddd"/></numFmts><fonts count="4">${[[11,'2C2925',false],[16,'2C2925',true],[10,'6D665D',false],[11,'FFFFFF',true]].map(([size,color,bold])=>`<font><sz val="${size}"/><color rgb="FF${color}"/><name val="Arial"/>${bold?'<b/>':''}</font>`).join('')}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF494137"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F0E8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">${xf(0,0)+xf(1,0)+xf(2,0)+xf(3,2,0,'center')+xf(0,0)+xf(0,3)+xf(0,0,164)+xf(0,3,164)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    files['xl/worksheets/sheet1.xml']=sheet('Travel Itinerary · '+m.title,`${m.start} - ${m.end} · 网页行程计划，交通时刻以实际预订为准`,['天数\nDay','日期\nDate','旅程\nJourney','路线\nRoute','游览安排\nItinerary','交通\nTransport','住宿\nAccommodation'],m.overview,[7,19,24,34,64,20,33],1);
    files['xl/worksheets/sheet2.xml']=sheet('逐站明细',`${m.start} - ${m.end} · 保留公开行程备注；未包含私人入住信息与账目`,['日期','旅程','站序','地点','行程备注','住宿标记','当天路线'],m.details,[19,24,7,42,90,12,35],0);
    return {files,model:m};
  }
  function create(trips){const {files,model:m}=filesFor(trips);return {bytes:zip(files),filename:m.filename,model:m};}
  const api={model,filesFor,create};if(typeof module==='object'&&module.exports)module.exports=api;else scope.TravelItineraryExport=api;
})(typeof window==='object'?window:globalThis);
