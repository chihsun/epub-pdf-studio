/* PDF.js resolves Adobe CJK CMaps and Type1 encodings; match exact object refs,
   never names (a magazine can contain hundreds of differently encoded subsets). */
export async function analyzeFontUsage(buffer,password,refs,{onProgress=()=>{},signal}={}){
  const pdfjs=await import('./vendor/pdfjs/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.mjs',import.meta.url).href;
  const task=pdfjs.getDocument({data:new Uint8Array(buffer),password,fontExtraProperties:true,
    cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,
    standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',import.meta.url).href,
    stopAtErrors:true,useSystemFonts:false});
  const abort=()=>{task.destroy().catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});
  const selected=new Set(refs),maps=new Map(refs.map(ref=>[ref,new Map()]));
  try{
    signal?.throwIfAborted();const doc=await task.promise;
    const refOf=font=>{
      const match=/^(\d+)R(\d*)$/.exec(font.sourceRef||'');
      return match?`${match[1]} ${match[2]||0} R`:null;
    };
    for(let pageNumber=1;pageNumber<=doc.numPages;pageNumber++){
      signal?.throwIfAborted();onProgress(pageNumber-1,doc.numPages);
      const page=await doc.getPage(pageNumber),ops=await page.getOperatorList();
      let current=null;const stack=[];
      const setFont=id=>{const font=page.commonObjs.get(id);if(!font?.sourceRef)throw Error('PDF.js 缺少字型來源資訊，請重新整理以載入新版引擎');current=refOf(font);};
      const visit=value=>{
        if(Array.isArray(value)){for(const item of value)visit(item);return;}
        if(!value||typeof value!=='object'||!Object.hasOwn(value,'unicode'))return;
        if(!selected.has(current))return;
        const code=value.originalCharCode,unicode=value.unicode;
        if(!Number.isInteger(code)||code<0||code>65535||typeof unicode!=='string'||!unicode.length)throw Error(`字型 ${current} 有無法還原的字元`);
        const map=maps.get(current),previous=map.get(code);
        if(previous&&(previous.unicode!==unicode||Math.abs(previous.width-value.width)>.01))throw Error(`字型 ${current} 字元對應衝突`);
        map.set(code,{unicode,width:value.width});
      };
      for(let i=0;i<ops.fnArray.length;i++){
        const op=ops.fnArray[i],args=ops.argsArray[i];
        if(op===pdfjs.OPS.save||op===pdfjs.OPS.paintFormXObjectBegin)stack.push(current);
        else if(op===pdfjs.OPS.restore||op===pdfjs.OPS.paintFormXObjectEnd)current=stack.pop()??null;
        else if(op===pdfjs.OPS.setFont)setFont(args[0]);
        else if(op===pdfjs.OPS.setGState){for(const [key,value]of args[0])if(key==='Font')setFont(value[0]);}
        else if([pdfjs.OPS.showText,pdfjs.OPS.showSpacedText,pdfjs.OPS.nextLineShowText,pdfjs.OPS.nextLineSetSpacingShowText].includes(op))visit(args);
      }
      page.cleanup();await new Promise(resolve=>setTimeout(resolve,0));
    }
    onProgress(doc.numPages,doc.numPages);
    return Object.fromEntries([...maps].map(([ref,map])=>[ref,[...map].map(([code,data])=>[code,data.unicode,data.width])]));
  }finally{signal?.removeEventListener('abort',abort);await task.destroy();}
}
