importScripts('./pdf-optimizer.worker.js?font-runtime=1.7.20');
let documentData,auth=[];
let type3Module,recoveryModule,recoveredMaps=new Map();
const paths=['/font-in.pdf','/font-inspect.json','/font-patch.json','/font-out.pdf','/font.ttf','/font-gids.bin'];
function run(args){const result=runQpdf(args);if(result.exitCode!==0)throw Error(`PDF 處理失敗（${args.find(a=>a.startsWith('--')&&!a.startsWith('--password='))||'寫入'}，代碼 ${result.exitCode}）：`+(result.stderr||result.stdout).slice(0,700));return result;}
function value(ref){return typeof ref==='string'?documentData.qpdf[1]['obj:'+ref]?.value:ref;}
function capability(f,ref){
 if(recoveredMaps.has(ref))return {supported:true,reason:`已由同份 PDF 補回對應（來源 ${recoveredMaps.get(ref).donors.join('、')}；僅適用已確認字元）`};
 if(['/Type1','/TrueType'].includes(f['/Subtype']))return {supported:true,reason:'Type1／單位元組字型'};
 if(f['/Subtype']==='/Type3')return type3Module.type3Support(f,value);
 if(f['/Subtype']!=='/Type0')return {supported:false,reason:'Type3 字型尚未支援'};
 const child=value(value(f['/DescendantFonts'])?.[0]),info=value(child?.['/CIDSystemInfo']);
 const cjk=info?.['/Registry']==='u:Adobe'&&['u:CNS1','u:GB1','u:Japan1','u:Korea1'].includes(info['/Ordering']);
 if(f['/Encoding']==='/Identity-V')return f['/ToUnicode']?{supported:true,reason:'直排 Identity-V，已有文字對應表'}:cjk?{supported:true,reason:'直排由 Adobe CJK 字元集補回對應'}:{supported:false,reason:'直排缺少可靠的 Unicode／Adobe CJK 對應'};
 if(f['/Encoding']!=='/Identity-H')return {supported:false,reason:'非 Identity-H／Identity-V 編碼尚未支援'};
 if(f['/ToUnicode'])return {supported:true,reason:'已有文字對應表'};
 if(cjk)return {supported:true,reason:'由 Adobe CJK 字元集補回對應'};
 return {supported:false,reason:'缺少可確認的 Unicode／Adobe CJK 對應，不能安全猜字'};
}
function readUnicode(ref){
 if(!/^\d+ \d+ R$/.test(ref||''))throw Error('請先執行逐頁字元分析');
 run([...auth,'--json','--json-object='+ref.split(' ').slice(0,2).join(','),'--json-stream-data=inline',paths[0],paths[1]]);
 const stream=JSON.parse(qpdf.FS.readFile(paths[1],{encoding:'utf8'})).qpdf[1]['obj:'+ref]?.stream;
 if(!stream?.data||stream.dict?.['/Filter'])throw Error('無法解碼 ToUnicode 串流');return atob(stream.data);
}
function readStreams(refs){
 const decoded=new Map(),list=[...refs];
 // Bound argv and transient JSON size: the WASM CLI has a small native stack.
 for(let start=0;start<list.length;start+=48){
  const batch=list.slice(start,start+48);
  run([...auth,'--json','--json-key=qpdf',...batch.map(ref=>'--json-object='+ref.split(' ').slice(0,2).join(',')),'--json-stream-data=inline',paths[0],paths[1]]);
  const objects=JSON.parse(qpdf.FS.readFile(paths[1],{encoding:'utf8'})).qpdf[1];
  for(const [key,obj]of Object.entries(objects))if(obj.stream&&!obj.stream.dict?.['/Filter']&&typeof obj.stream.data==='string')decoded.set(key.slice(4),atob(obj.stream.data));
  self.postMessage({type:'progress',message:`正在讀取 PDF 內容…${Math.min(start+batch.length,list.length)}／${list.length} 個內容流`});
 }
 return decoded;
}
self.addEventListener('message',event=>{
 const m=event.data;if(!['font-inspect','font-replace'].includes(m.type))return;
 let phase='載入 PDF';
 (async()=>{
  await initQpdf();
  type3Module??=await import('./pdf-font-type3.js');
  recoveryModule??=await import('./pdf-font-recovery.js');
  if(m.type==='font-inspect'){
    cleanup(paths);documentData=null;recoveredMaps=new Map();auth=m.password?['--password='+m.password]:[];
    assertPdf(new Uint8Array(m.buffer));qpdf.FS.writeFile(paths[0],new Uint8Array(m.buffer));
    run([...auth,'--check',paths[0]]);run([...auth,'--json',paths[0],paths[1]]);
    const raw=qpdf.FS.readFile(paths[1],{encoding:'utf8'});
    if(/"\/ByteRange"\s*:/.test(raw))throw Error('已簽章 PDF 暫不支援替換字型');
    documentData=JSON.parse(raw);
    const sourceFonts=Object.entries(documentData.qpdf[1]).filter(([,obj])=>obj.value?.['/Type']==='/Font').map(([key,obj])=>[key.slice(4),obj.value]);
    let identities=sourceFonts.map(([ref,f])=>({ref,font:f,id:recoveryModule.recoveryIdentity(f,value)})).filter(x=>x.id);
    const collectionKey=id=>JSON.stringify([id.subtype,id.registry,id.ordering]);
    const neededCollections=new Set(identities.filter(x=>!x.font['/ToUnicode']&&!capability(x.font).supported).map(x=>collectionKey(x.id)));
    identities=identities.filter(x=>neededCollections.has(collectionKey(x.id)));
    if(neededCollections.size){
      phase='比對同份 PDF 字型';
      self.postMessage({type:'progress',message:'正在比對同份 PDF 的內嵌字型及文字對應表…'});
      const refs=new Set();for(const {font,id}of identities){refs.add(id.program);if(id.gid.endsWith(' R'))refs.add(id.gid);if(typeof font['/ToUnicode']==='string')refs.add(font['/ToUnicode']);}
      const streams=readStreams(refs),fingerprints=new Map();
      for(const {id}of identities)for(const ref of [id.program,...(id.gid.endsWith(' R')?[id.gid]:[])]){
        if(fingerprints.has(ref)||!streams.has(ref))continue;
        const bytes=Uint8Array.from(streams.get(ref),c=>c.charCodeAt(0));
        // On insecure HTTP origins WebCrypto may be absent: shared object refs
        // remain conclusive, but distinct streams cannot be paired there.
        const hash=globalThis.crypto?.subtle?await crypto.subtle.digest('SHA-256',bytes):null;
        const dict=documentData.qpdf[1]['obj:'+ref]?.stream?.dict||{};
        // FontFile3 subtype selects how identical bytes are interpreted.
        fingerprints.set(ref,JSON.stringify([dict['/Subtype']||null,hash?[...new Uint8Array(hash)]:ref]));
      }
      recoveredMaps=recoveryModule.recoverDocumentMappings(sourceFonts,{resolve:value,fingerprints,readUnicode:ref=>{if(!streams.has(ref))throw Error('對應流無法解碼');return streams.get(ref);}});
      for(const ref of recoveredMaps.keys())if(capability(value(ref)).supported)recoveredMaps.delete(ref);
    }
    const fonts=[];
    for(const [key,obj] of Object.entries(documentData.qpdf[1])){
      const f=obj.value;if(f?.['/Type']!=='/Font'||!['/Type0','/Type1','/TrueType','/Type3'].includes(f['/Subtype']))continue;
      fonts.push({ref:key.slice(4),name:f['/BaseFont']||(f['/Subtype']==='/Type3'?'Type3 文字輪廓':key),...capability(f,key.slice(4))});
    }
    self.postMessage({type:'fonts',fonts,pages:documentData.pages.length});return;
  }
  if(!documentData)throw Error('請先分析 PDF');
  const {parseUnicodeMap,replacementGids,glyphCode,makeToUnicode}=await import('./pdf-font-core.js');
  const selected=m.refs;if(!selected?.length)throw Error('請選擇要替換的字型');
  let decoded=new Map();
  const type3Refs=new Set();for(const ref of selected){const f=value(ref);if(f?.['/Subtype']!=='/Type3')continue;if(typeof f['/ToUnicode']==='string')type3Refs.add(f['/ToUnicode']);for(const p of Object.values(value(f['/CharProcs'])||{}))if(typeof p==='string')type3Refs.add(p);}
  if(type3Refs.size){
    phase='讀取 Type3 字形';self.postMessage({type:'progress',message:'正在讀取 Type3 對應表與字形程式…'});
    decoded=readStreams(type3Refs);
  }
  const changed={},header={...documentData.qpdf[0]};let next=Number(header.maxobjectid);
  const add=obj=>{const ref=`${++next} 0 R`;changed['obj:'+ref]=obj;return ref;};
  qpdf.FS.writeFile(paths[4],new Uint8Array(m.font.bytes));
  const fontFile=add({stream:{dict:{'/Length1':m.font.bytes.byteLength},datafile:paths[4]}});
  const name='/EPUBStudioReplacement';
  const descriptorValue={'/Type':'/FontDescriptor','/FontName':name,'/Flags':4,'/FontBBox':[-1000,-1000,2000,2000],'/ItalicAngle':0,'/Ascent':m.font.ascent,'/Descent':m.font.descent,'/CapHeight':m.font.ascent,'/StemV':80,'/FontFile2':fontFile};
  const descriptor=add({value:descriptorValue});
  const commonOnly=m.scope==='common',specs=new Map();
  const unicodeGids=new Uint8Array(m.font.gids);let verticalInfo=null,verticalError=null;
  if(selected.some(ref=>value(ref)?.['/Encoding']==='/Identity-V')){
    try{const {buildVerticalGids}=await import('./pdf-font-vertical.js');verticalInfo=buildVerticalGids(new Uint8Array(m.font.bytes),unicodeGids);}catch(error){verticalError=error;}
  }
  const {isCommonCharacter,rewriteCommonFontContent}=commonOnly?await import('./pdf-font-content.js'):{};
  let replacedCount=0,type3ReplacedCount=0,skippedCount=0,preservedCodeCount=0;const preservedFonts=[],preservedCharacters=[];
  const recordKept=(ref,name,characters)=>{const previous=preservedCharacters.find(r=>r.ref===ref);if(previous)previous.characters=[...new Set([...previous.characters,...characters])];else preservedCharacters.push({ref,name,characters:[...new Set(characters)]});};
  const addText=text=>{const bytes=new TextEncoder().encode(text);let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return add({stream:{dict:{},data:btoa(binary)}});};
  let type3TargetRef=null,type3Bounds=null;
  const type3Target=()=>{
    if(type3TargetRef)return type3TargetRef;
    // One shared Unicode font avoids compiling a full TTF for every tiny Type3 subset.
    let binary='';for(let i=0;i<unicodeGids.length;i+=8192)binary+=String.fromCharCode(...unicodeGids.subarray(i,i+8192));
    const gidRef=add({stream:{dict:{},data:btoa(binary)}});
    const unicode=addText('/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /StudioType3Unicode def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap CMapName currentdict /CMap defineresource pop end end');
    const child=add({value:{'/Type':'/Font','/Subtype':'/CIDFontType2','/BaseFont':name,'/CIDSystemInfo':{'/Registry':'u:Adobe','/Ordering':'u:Identity','/Supplement':0},'/FontDescriptor':descriptor,'/CIDToGIDMap':gidRef,'/DW':1000}});
    return type3TargetRef=add({value:{'/Type':'/Font','/Subtype':'/Type0','/BaseFont':name,'/Encoding':'/Identity-H','/DescendantFonts':[child],'/ToUnicode':unicode}});
  };
  for(const ref of selected){
    phase='替換字型 '+ref;
    const f=value(ref);if(!f||!capability(f,ref).supported)throw Error('所選字型編碼不支援');
    const type3=f['/Subtype']==='/Type3',simple=f['/Subtype']!=='/Type0',vertical=f['/Encoding']==='/Identity-V',codeBytes=simple?1:2;
    const old=simple?f:value(value(f['/DescendantFonts'])?.[0]);
    if(!old)throw Error('無法讀取原始字型');
    let entries=m.maps?.[ref];
    if(m.maps&&!Array.isArray(entries))throw Error('缺少逐頁字元分析結果');
    if(entries?.length===0){skippedCount++;continue;}
    const recovery=recoveredMaps.get(ref);
    if(recovery){
      if(!entries)throw Error('同份 PDF 補回對應需先完成逐頁字元分析');
      const verified=recoveryModule.recoveredUsage(entries,recovery);
      if(verified.unknown.length){
        if(commonOnly){preservedCodeCount+=verified.unknown.length;recordKept(ref,f['/BaseFont']||ref,verified.unknown.map(([code])=>'未對應碼 0x'+code.toString(16)));}
        else if(m.missingPolicy==='preserve-font'){preservedFonts.push({ref,name:f['/BaseFont']||ref,reason:'同份 PDF 對應表未涵蓋全部使用字元，保留整個字型',missing:[]});continue;}
        else throw Error(`${ref}：同份 PDF 對應表缺少 ${verified.unknown.length} 個使用字元`);
      }
      entries=verified.entries;
      if(!entries.length){preservedFonts.push({ref,name:f['/BaseFont']||ref,reason:'同份 PDF 對應表未涵蓋使用字元，保留原樣',missing:[]});continue;}
    }
    if(!entries)entries=[...parseUnicodeMap(readUnicode(f['/ToUnicode']),codeBytes)].map(([code,cp])=>[code,String.fromCodePoint(cp),0]);
    if(type3){
      let proof;try{const source=decoded.get(f['/ToUnicode']);if(source===undefined)throw Error('無法讀取 Type3 ToUnicode');proof=parseUnicodeMap(source,1);}catch(error){
        if(commonOnly||m.missingPolicy==='preserve-font'){preservedFonts.push({ref,name:f['/BaseFont']||ref,reason:'無法確認 Type3 對應：'+error.message,missing:[]});continue;}throw error;
      }
      const unknown=entries.filter(([code,unicode])=>!proof.has(code)||String.fromCodePoint(proof.get(code))!==unicode);
      if(unknown.length){
        if(commonOnly){preservedCodeCount+=unknown.length;recordKept(ref,f['/BaseFont']||ref,unknown.map(([,unicode])=>unicode));entries=entries.filter(([code,unicode])=>proof.has(code)&&String.fromCodePoint(proof.get(code))===unicode);if(!entries.length){preservedFonts.push({ref,name:ref,reason:'Type3 使用字元無明確 ToUnicode，保留原樣',missing:[]});continue;}}
        else if(m.missingPolicy==='preserve-font'){preservedFonts.push({ref,name:ref,reason:'Type3 部分字元缺少明確 ToUnicode，保留整個字型',missing:[]});continue;}
        else throw Error(`Type3 ${ref} 部分字元缺少明確 ToUnicode`);
      }
    }
    if(vertical&&verticalError){
      if(commonOnly||m.missingPolicy==='preserve-font'){preservedFonts.push({ref,name:f['/BaseFont'],reason:verticalError.message,missing:[]});continue;}
      throw verticalError;
    }
    const fontGids=vertical?verticalInfo.gids:unicodeGids;
    if(commonOnly){
      const originalCount=entries.length,gids=fontGids,kept=[];
      entries=entries.filter(([,unicode])=>{const cp=unicode.codePointAt(0),replace=isCommonCharacter(unicode)&&Boolean(gids[cp*2]||gids[cp*2+1]);if(!replace)kept.push(unicode);return replace;});
      preservedCodeCount+=originalCount-entries.length;
      if(kept.length)recordKept(ref,f['/BaseFont']||ref,kept);
      if(!entries.length){preservedFonts.push({ref,name:f['/BaseFont']||(type3?'Type3 '+ref:ref),reason:'僅含特殊字元或新字型缺字，保留原字型',missing:[]});continue;}
    }
    let gids;try{
      const used=new Map();for(const [code,unicode]of entries){if(!Number.isInteger(code)||code<0||code>=256**codeBytes)throw Error('字元碼超出來源編碼範圍');used.set(code,glyphCode(unicode));}
      if(vertical){const unavailable=[...used.values()].filter(cp=>verticalInfo.unavailable.has(cp));if(unavailable.length){const error=Error('新字型缺少可靠的直排標點字形：'+unavailable.map(cp=>String.fromCodePoint(cp)).slice(0,12).join('、'));error.code='FONT_UNSUPPORTED_GLYPH';throw error;}}
      gids=replacementGids(used,fontGids);
    }catch(e){
      if(m.missingPolicy==='preserve-font'&&['FONT_MISSING_GLYPHS','FONT_UNSUPPORTED_GLYPH'].includes(e.code)){
        preservedFonts.push({ref,name:f['/BaseFont'],reason:e.message,missing:e.missing||[]});continue;
      }
      throw Error(`${f['/BaseFont']||(type3?'Type3':ref)} (${ref})：${e.message}`);
    }
    if(type3){
      try{type3Bounds??=type3Module.type3GlyphBounds(new Uint8Array(m.font.bytes),unicodeGids);const replacement=await type3Module.replaceType3Programs(f,entries,type3Target(),{resolve:value,add,glyphBounds:type3Bounds,readStream:ref=>{if(!decoded.has(ref))throw Error('無法讀取 Type3 字形程式');return decoded.get(ref);}});changed['obj:'+ref]={value:replacement};type3ReplacedCount++;replacedCount++;continue;}
      catch(error){if(commonOnly||m.missingPolicy==='preserve-font'){preservedFonts.push({ref,name:f['/BaseFont']||ref,reason:error.message,missing:[]});continue;}throw error;}
    }
    let binary='';for(let i=0;i<gids.length;i+=8192)binary+=String.fromCharCode(...gids.subarray(i,i+8192));
    const gidRef=add({stream:{dict:{},data:btoa(binary)}});
    let widths=old['/W'],defaultWidth=old['/DW']??1000;
    if(simple){
      const originalWidths=value(f['/Widths']);
      if(Array.isArray(originalWidths))widths=[f['/FirstChar']??0,originalWidths];
      else{if(!m.maps)throw Error('缺少原始字寬，請先逐頁分析');widths=entries.flatMap(([code,,width])=>{if(!Number.isFinite(width))throw Error('無法確認原始字寬');return [code,[width]];});}
      defaultWidth=value(f['/FontDescriptor'])?.['/MissingWidth']??0;
    }
    // Separate descriptors prevent viewer font caches merging different W2/DW2 metrics.
    const fontDescriptor=vertical?add({value:{...descriptorValue}}):descriptor;
    const cid=add({value:{'/Type':'/Font','/Subtype':'/CIDFontType2','/BaseFont':name,'/CIDSystemInfo':{'/Registry':'u:Adobe','/Ordering':'u:Identity','/Supplement':0},'/FontDescriptor':fontDescriptor,'/CIDToGIDMap':gidRef,'/DW':defaultWidth,...(widths?{'/W':widths}: {}),...(vertical?{'/DW2':old['/DW2']??[880,-1000],...(old['/W2']?{'/W2':old['/W2']}:{})}:{})}});
    const encoding=simple?addText('/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def /CMapName /StudioByteEncoding def /CMapType 1 def /WMode 0 def 1 begincodespacerange <00> <FF> endcodespacerange 1 begincidrange <00> <FF> 0 endcidrange endcmap CMapName currentdict /CMap defineresource pop end end'):vertical?'/Identity-V':'/Identity-H';
    const toUnicode=addText(makeToUnicode(entries,codeBytes));
    const newFont={value:{'/Type':'/Font','/Subtype':'/Type0','/BaseFont':name,'/Encoding':encoding,'/DescendantFonts':[cid],'/ToUnicode':toUnicode}};
    if(commonOnly)specs.set(ref,{ref,targetRef:add(newFont),codeBytes,codes:new Set(entries.map(([code])=>code))});
    else changed['obj:'+ref]=newFont;
    replacedCount++;
    if(replacedCount%20===0)self.postMessage({type:'progress',message:`正在嵌入字型…已處理 ${replacedCount} 個字型物件`});
  }
  if(!replacedCount)throw Error(preservedFonts.length?'所選字型全部保留原樣，沒有字型可替換。原因：'+preservedFonts[0].reason:'選取的字型未出現在可分析的文字中，未產生替換檔');
  if(commonOnly&&specs.size){
    phase='處理逐字替換內容';
    self.postMessage({type:'progress',message:'正在分開套用常用字元與原字型，保留特殊字元…'});
    const refs=new Set();for(const page of documentData.pages){const contents=value(value(page.object)['/Contents']);for(const ref of Array.isArray(contents)?contents:[value(page.object)['/Contents']])if(typeof ref==='string')refs.add(ref);}
    for(const [key,obj]of Object.entries(documentData.qpdf[1]))if(obj.stream?.dict?.['/Subtype']==='/Form'||obj.stream?.dict?.['/PatternType']===1)refs.add(key.slice(4));
    const streams=readStreams(refs);
    const used=await rewriteCommonFontContent(documentData,specs,{changed,add,readStream:ref=>{
      if(!streams.has(ref))throw Error('無法解碼逐字替換所需的 PDF 內容流');return streams.get(ref);
    }});
    replacedCount=used.size+type3ReplacedCount;if(!replacedCount)throw Error('沒有找到可逐字替換的文字運算子，未輸出檔案');
  }
  header.maxobjectid=next;qpdf.FS.writeFile(paths[2],JSON.stringify({qpdf:[header,changed]}));
  phase='輸出 PDF';
  run([...auth,paths[0],'--update-from-json='+paths[2],'--object-streams=generate',paths[3]]);
  run([...auth,'--check',paths[3]]);
  const buffer=qpdf.FS.readFile(paths[3]).slice().buffer;self.postMessage({type:'result',buffer,replacedCount,type3ReplacedCount,skippedCount,preservedFonts,preservedCharacters,scope:m.scope||'all',preservedCodeCount},[buffer]);
 })().catch(error=>self.postMessage({type:'error',message:phase+'：'+(error?.message||String(error))}));
});
