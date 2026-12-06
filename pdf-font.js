import {loadEditableWatermarkFont} from './font-options.js';
import {analyzeFontUsage} from './pdf-font-analysis.js';
const $=id=>document.getElementById(id);
let worker=null,result=null,url=null,busy=false,previewTask=null;
let analysisController=null,cachedMaps=null;
const status=text=>{$('font-status').textContent=text;};
function clearOutput(){result=null;$('font-download').hidden=true;$('font-preview').hidden=true;$('font-preserved').hidden=true;$('font-preserved-list').replaceChildren();if(url)URL.revokeObjectURL(url);url=null;}
function controls(working){busy=working;for(const el of document.querySelectorAll('#pdf-font-replace input,#pdf-font-replace select,#font-inspect,#font-run,#font-preview-button'))el.disabled=working;$('font-cancel').hidden=!working;if(!working)$('font-progress').hidden=true;}
function reset(){analysisController?.abort();analysisController=null;cachedMaps=null;worker?.terminate();worker=null;clearOutput();$('font-source').replaceChildren();controls(false);status('請選擇 PDF，按「分析原有字型」。');}
for(const id of ['font-pdf','font-password'])$(id).addEventListener('input',reset);
for(const id of ['font-file','font-source','font-missing-policy','font-character-scope'])$(id).addEventListener('change',()=>{clearOutput();status('設定已變更，請重新產生 PDF。');});
$('font-inspect').addEventListener('click',async()=>{
 const file=$('font-pdf').files[0];if(!file){status('請先選擇 PDF');return;}if(file.size>300*1024*1024){status('第一版支援 300 MB 以下的 PDF');return;}
 reset();controls(true);status('正在分析 PDF 字型…');
 worker=new Worker(new URL('./pdf-font.worker.js',import.meta.url));
 worker.onerror=()=>{controls(false);status('PDF 引擎無法執行，請重新分析');worker?.terminate();worker=null;};
 worker.onmessage=event=>{
  const m=event.data;
  if(m.type==='fonts'){
   $('font-source').replaceChildren();
   for(const f of m.fonts){const option=new Option(`${f.name.replace(/^\//,'')} (${f.ref}) — ${f.reason|| (f.supported?'支援':'暫不支援')}`,f.ref);option.disabled=!f.supported;$('font-source').add(option);}
   const supported=[...$('font-source').options].filter(o=>!o.disabled);supported.forEach(o=>o.selected=true);
   $('font-page').max=m.pages;
   status(`共 ${m.pages} 頁，${supported.length} 個可替換字型。可多選；未選字型保留。${supported.length?'':'此檔案不在第一版支援範圍。'}`);controls(false);
  }else if(m.type==='result'){
   result=m.buffer;url=URL.createObjectURL(new Blob([result],{type:'application/pdf'}));
   $('font-download').href=url;$('font-download').download=$('font-pdf').files[0].name.replace(/\.pdf$/i,'')+'-字型替換.pdf';$('font-download').hidden=false;
   const preserved=m.preservedFonts||[];
   const characterReports=(m.preservedCharacters||[]).map(item=>({...item,reason:'保留原字型的字元：'+item.characters.slice(0,12).map(text=>`「${text}」`).join('、')+(item.characters.length>12?'…':'')}));
   const reported=new Set(characterReports.map(item=>item.ref));
   const reports=m.scope==='common'?[...characterReports,...preserved.filter(item=>!reported.has(item.ref))]:preserved;
   for(const item of reports){const li=document.createElement('li');li.textContent=`${item.name} (${item.ref})：${item.reason}`;$('font-preserved-list').append(li);}
   $('font-preserved').hidden=!reports.length;
   controls(false);status(m.scope==='common'?`常用字元替換完成：${m.replacedCount} 個字型物件。特殊字元與新字型缺少的字元保留原字型。請預覽確認後下載。`:`替換完成：${m.replacedCount} 個字型物件；因缺字保留原樣 ${preserved.length} 個；略過 ${m.skippedCount} 個未使用字型。請預覽檢查字距與字形，再下載 PDF。`);
  }else if(m.type==='progress'){status(m.message);}else if(m.type==='error'){controls(false);clearOutput();status(m.message);}
 };
 try{const buffer=await file.arrayBuffer();worker.postMessage({type:'font-inspect',buffer,password:$('font-password').value},[buffer]);}catch(e){controls(false);status(e.message);}
});
$('font-run').addEventListener('click',async()=>{
 if(!worker||!$('font-source').options.length){status('請先分析原有字型');return;}
 const refs=[...$('font-source').selectedOptions].filter(o=>!o.disabled).map(o=>o.value);
 if(!refs.length){status('請選擇要替換的字型');return;}
 const file=$('font-file').files[0];if(!file||!file.name.toLowerCase().endsWith('.ttf')){status('請上傳 TTF 字型檔');return;}
 clearOutput();controls(true);status('正在檢查字型與缺字，並替換字型…');
 const activeWorker=worker;
 try{const font=await loadEditableWatermarkFont(file);if(worker!==activeWorker)return;
  if(!cachedMaps){
   analysisController=new AbortController();
   const allRefs=[...$('font-source').options].filter(o=>!o.disabled).map(o=>o.value);
   const maps=await analyzeFontUsage(await $('font-pdf').files[0].arrayBuffer(),$('font-password').value,allRefs,{signal:analysisController.signal,onProgress:(done,total)=>{
    const progress=$('font-progress');progress.hidden=false;progress.max=total;progress.value=done;if(done%5===0||done===total)status(`正在還原文字編碼與字型使用情形…${done}／${total} 頁`);
   }});
   if(worker!==activeWorker)return;cachedMaps=maps;analysisController=null;
  }
  $('font-progress').hidden=true;status('正在檢查實際使用字元並嵌入字型…');
  worker.postMessage({type:'font-replace',refs,maps:cachedMaps,scope:$('font-character-scope').value,missingPolicy:$('font-missing-policy').value,font:{bytes:font.bytes,gids:font.metrics.cidMap,ascent:Math.round(font.metrics.ascender/font.metrics.upm*1000),descent:Math.round(font.metrics.descender/font.metrics.upm*1000)}});
 }catch(e){if(worker!==activeWorker)return;controls(false);status(e.message);}
});
$('font-cancel').addEventListener('click',()=>{reset();status('已取消，請重新分析 PDF。');});
$('font-preview-button').addEventListener('click',async()=>{
 if(busy)return;if(!result){status('請先產生替換後的 PDF');return;}
 const pageNumber=Number($('font-page').value);
 if(!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>Number($('font-page').max)){status('請輸入有效頁碼');return;}
 controls(true);$('font-cancel').hidden=true;status('正在產生單頁預覽…');
 const docs=[];
 try{
  const pdfjs=await import('./vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.mjs',import.meta.url).href;
  for(const [index,buffer]of [await $('font-pdf').files[0].arrayBuffer(),result.slice(0)].entries()){
   previewTask=pdfjs.getDocument({data:new Uint8Array(buffer),password:$('font-password').value,cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',import.meta.url).href});
   docs.push(previewTask);const doc=await previewTask.promise;const page=await doc.getPage(pageNumber),base=page.getViewport({scale:1});
   const viewport=page.getViewport({scale:Math.min(1.5,760/base.width,1400/base.height)}),canvas=$(index?'font-after':'font-before');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
  }
  $('font-preview').hidden=false;status(`第 ${pageNumber} 頁預覽完成。請檢查擠字、標點、粗斜體與缺字。`);
 }catch(e){status('預覽失敗：'+e.message);}finally{for(const doc of docs)await doc.destroy();previewTask=null;controls(false);}
});
