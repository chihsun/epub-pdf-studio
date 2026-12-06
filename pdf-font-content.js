/* Content-stream edits for selective font replacement. Original text bytes,
   widths, spacing, matrices, and all non-text operators are retained. */
export function isCommonCharacter(text){
  if([...text].length!==1)return false;
  const cp=text.codePointAt(0);
  return (cp>=0x20&&cp<=0x7e)||(cp>=0x3400&&cp<=0x4dbf)||(cp>=0x4e00&&cp<=0x9fff)||
    (cp>=0x3000&&cp<=0x303f)||(cp>=0xff01&&cp<=0xff60)||[0x00b7,0x2013,0x2014,0x2018,0x2019,0x201c,0x201d,0x2026].includes(cp);
}

const white=c=>c!==undefined&&/[\x00\t\n\f\r ]/.test(c);
const delimiter=c=>c===undefined||white(c)||'()<>[]{}/%'.includes(c);
export function tokenizeContent(source){
  let i=0;
  const next=()=>{
    while(i<source.length){if(white(source[i])){i++;continue;}if(source[i]==='%'){while(i<source.length&&!/[\r\n]/.test(source[i]))i++;continue;}break;}
    if(i>=source.length)return null;
    const start=i,c=source[i++];let token;
    if(c==='('){
      let depth=1;const bytes=[];
      while(i<source.length&&depth){let c=source[i++];if(c==='\\'){
        if(i>=source.length)throw Error('PDF 文字字串未結束');c=source[i++];
        if(c==='\r'||c==='\n'){if(c==='\r'&&source[i]==='\n')i++;continue;}
        if(/[0-7]/.test(c)){let oct=c;for(let n=0;n<2&&/[0-7]/.test(source[i]||'!');n++)oct+=source[i++];bytes.push(parseInt(oct,8)&255);continue;}
        const escapes={n:10,r:13,t:9,b:8,f:12};bytes.push(escapes[c]??c.charCodeAt(0));continue;
      }if(c==='(')depth++;if(c===')'&&!--depth)break;
      if(c==='\r'){if(source[i]==='\n')i++;c='\n';}bytes.push(c.charCodeAt(0));}
      if(depth)throw Error('PDF 文字字串未結束');token={type:'string',bytes};
    }else if(c==='<'&&source[i]!=='<'){
      let hex='';while(i<source.length&&source[i]!=='>'){const ch=source[i++];if(white(ch))continue;if(!/[\da-f]/i.test(ch))throw Error('無效的 PDF 十六進位字串');hex+=ch;}
      if(source[i++]!=='>')throw Error('PDF 十六進位字串未結束');if(hex.length%2)hex+='0';token={type:'string',bytes:hex.match(/../g)?.map(h=>parseInt(h,16))||[]};
    }else if(c==='['){const items=[];while(true){const t=next();if(!t)throw Error('PDF 陣列未結束');if(t.type==='close-array')break;items.push(t);}token={type:'array',items};
    }else if(c==='<'&&source[i]==='<'){
      i++;while(true){const t=next();if(!t)throw Error('PDF 字典未結束');if(t.type==='close-dict')break;}token={type:'dict'};
    }else if(c==='>'&&source[i]==='>'){i++;token={type:'close-dict'};
    }else if(c===']')token={type:'close-array'};
    else if(c==='/'){while(i<source.length&&!delimiter(source[i]))i++;token={type:'name',value:source.slice(start,i).replace(/#([\da-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)))};
    }else{
      while(i<source.length&&!delimiter(source[i]))i++;
      const raw=source.slice(start,i);token={type:/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw)?'number':'operator',value:raw};
    }
    return {...token,start,end:i,raw:source.slice(start,i)};
  };
  const tokens=[];let token;while((token=next())){if(token.type==='operator'&&token.value==='BI')throw Error('含 inline image 的內容流暫不支援逐字替換，請改用整個字型模式');tokens.push(token);}return tokens;
}

export function rewriteTextOperators(source,bindings,graphicsFonts=new Map(),onReplace=()=>{}){
  if(!bindings.size&&![...graphicsFonts.values()].some(Boolean))return source;
  let current=null,rendered=null,operands=[],patches=[];const stack=[];
  const select=replace=>{
    const {spec,targetName,originalName}=current.binding,ref=replace?spec.targetRef:spec.ref;
    if(rendered?.ref===ref&&rendered.size===current.size)return '';
    rendered={ref,size:current.size};return `${replace?targetName:originalName} ${current.size} Tf\n`;
  };
  const show=token=>{
    if(token?.type!=='string')throw Error('無效的 PDF 文字運算子');
    const {spec,targetName,originalName}=current.binding,n=spec.codeBytes;
    if(token.bytes.length%n)throw Error('PDF 文字位元組與字型編碼不符');
    const runs=[];for(let i=0;i<token.bytes.length;i+=n){let code=0;for(let j=0;j<n;j++)code=code*256+token.bytes[i+j];const replace=spec.codes.has(code);let run=runs.at(-1);if(!run||run.replace!==replace){run={replace,bytes:[]};runs.push(run);}run.bytes.push(...token.bytes.slice(i,i+n));if(replace)onReplace(spec.ref,code);}
    return runs.map(run=>select(run.replace)+`<${run.bytes.map(b=>b.toString(16).padStart(2,'0')).join('')}> Tj`).join('\n');
  };
  for(const token of tokenizeContent(source)){
    if(token.type!=='operator'){operands.push(token);continue;}
    const op=token.value;
    if(op==='BI')throw Error('含 inline image 的內容流暫不支援逐字替換，請改用整個字型模式');
    // Leave the original font active before operators that can inherit it in
    // a Form, pattern or graphics-state save. Consecutive text runs keep their
    // font, avoiding artificial text-extraction boundaries between Tj calls.
    if(current&&['Do','gs','q','Q','BT','ET','f','F','f*','S','s','B','B*','b','b*','sh','n'].includes(op)){
      const restore=select(false);if(restore)patches.push({start:operands[0]?.start??token.start,end:operands[0]?.start??token.start,text:restore});
    }
    if(op==='q')stack.push({current,rendered});
    else if(op==='Q'){const state=stack.pop();current=state?.current??null;rendered=state?.rendered??null;}
    else if(op==='Tf'){
      if(operands.length!==2||operands[0].type!=='name'||operands[1].type!=='number')throw Error('無效的 Tf 字型設定');
      const binding=bindings.get(operands[0].value);current=binding?{binding,size:operands[1].raw}:null;
      if(current&&rendered?.ref===binding.spec.targetRef&&rendered.size===current.size)patches.push({start:operands[0].start,end:token.end,text:`${binding.targetName} ${current.size} Tf`});
      else rendered=current?{ref:binding.spec.ref,size:current.size}:null;
    }else if(op==='gs'){
      const name=operands[0]?.value;if(graphicsFonts.has(name)){current=graphicsFonts.get(name);rendered=current?{ref:current.binding.spec.ref,size:current.size}:null;}
    }else if(current&&['Tj','TJ',"'",'"'].includes(op)){
      let replacement='';
      if(op==='TJ'){
        if(operands.length!==1||operands[0].type!=='array')throw Error('無效的 TJ 陣列');
        replacement=operands[0].items.map(t=>t.type==='number'?`[${t.raw}] TJ`:show(t)).join('\n');
      }else if(op==='"'){
        if(operands.length!==3||operands[0].type!=='number'||operands[1].type!=='number')throw Error('無效的文字間距運算子');
        replacement=`${operands[0].raw} Tw ${operands[1].raw} Tc T*\n`+show(operands[2]);
      }else{
        if(operands.length!==1)throw Error('無效的文字顯示運算子');
        replacement=(op==="'"?'T*\n':'')+show(operands[0]);
      }
      patches.push({start:operands[0].start,end:token.end,text:replacement});
    }
    operands=[];
  }
  const restore=current?select(false):'';
  let cursor=0,result='';for(const patch of patches){result+=source.slice(cursor,patch.start)+patch.text;cursor=patch.end;}return result+source.slice(cursor)+(restore?'\n'+restore:'');
}

export async function rewriteCommonFontContent(data,specs,{readStream,add,changed}){
  const objects=data.qpdf[1],resolve=r=>typeof r==='string'?objects['obj:'+r]?.value:r;
  const toBase64=text=>{let s='';for(let i=0;i<text.length;i+=8192)s+=text.slice(i,i+8192);return btoa(s);};
  const used=new Set(),memo=new Map(),active=new Set();
  const rewriteResources=async(raw,depth=0,content='')=>{
    if(depth>40)throw Error('PDF 資源巢狀深度超出支援範圍');
    const source=resolve(raw)||{},resources={...source},fonts={...resolve(source['/Font'])};
    const invoked={Do:new Set(),gs:new Set(),scn:new Set(),SCN:new Set()};let operands=[];
    for(const token of tokenizeContent(content)){if(token.type==='operator'){if(invoked[token.value]&&operands.at(-1)?.type==='name')invoked[token.value].add(operands.at(-1).value);operands=[];}else operands.push(token);}
    const byRef=new Map(),bindings=new Map(),graphicsFonts=new Map();
    const bind=ref=>{
      if(byRef.has(ref))return byRef.get(ref);const spec=specs.get(ref);if(!spec)return null;
      const name=prefix=>{let name='/'+prefix+ref.replaceAll(' ','_');while(Object.hasOwn(fonts,name))name+='x';return name;};
      const targetName=name('StudioNew'),originalName=name('StudioOriginal');fonts[targetName]=spec.targetRef;fonts[originalName]=ref;
      const binding={spec,targetName,originalName};byRef.set(ref,binding);return binding;
    };
    for(const [name,ref]of Object.entries(fonts)){const binding=bind(ref);if(binding)bindings.set(name,binding);}
    const gs={...resolve(source['/ExtGState'])};
    for(const [name,ref]of Object.entries(gs)){
      const dict=resolve(ref),font=resolve(dict?.['/Font']);
      if(font){const binding=bind(font[0]);graphicsFonts.set(name,binding?{binding,size:String(font[1])}:null);}
      const smask=resolve(dict?.['/SMask']);if(invoked.gs.has(name)&&smask?.['/G'])gs[name]={...dict,'/SMask':{...smask,'/G':await rewriteForm(smask['/G'],source,depth+1)}};
    }
    if(Object.keys(fonts).length)resources['/Font']=fonts;
    const xobjects={...resolve(source['/XObject'])};for(const [name,ref]of Object.entries(xobjects))if(invoked.Do.has(name)&&objects['obj:'+ref]?.stream?.dict?.['/Subtype']==='/Form')xobjects[name]=await rewriteForm(ref,source,depth+1);
    if(Object.keys(xobjects).length)resources['/XObject']=xobjects;
    const patterns={...resolve(source['/Pattern'])};for(const [name,ref]of Object.entries(patterns))if((invoked.scn.has(name)||invoked.SCN.has(name))&&objects['obj:'+ref]?.stream?.dict?.['/PatternType']===1)patterns[name]=await rewriteForm(ref,source,depth+1);
    if(Object.keys(patterns).length)resources['/Pattern']=patterns;
    if(Object.keys(gs).length)resources['/ExtGState']=gs;
    return {resources,bindings,graphicsFonts};
  };
  const rewriteForm=async(ref,inherited,depth)=>{
    const stream=objects['obj:'+ref]?.stream;if(!stream)return ref;
    const raw=stream.dict['/Resources']||inherited;
    const key=ref+'|'+JSON.stringify(resolve(raw)||{});if(memo.has(key))return memo.get(key);
    if(active.has(key))throw Error('循環引用的 Form／Pattern 暫不支援逐字替換');active.add(key);
    const source=await readStream(ref),context=await rewriteResources(raw,depth,source);
    const content=rewriteTextOperators(source,context.bindings,context.graphicsFonts,ref=>used.add(ref));
    const dict={...stream.dict,'/Resources':context.resources};delete dict['/Filter'];delete dict['/DecodeParms'];delete dict['/Length'];
    const replacement=add({stream:{dict,data:toBase64(content)}});memo.set(key,replacement);active.delete(key);return replacement;
  };
  const rewriteAppearance=async(ap,resources)=>{
    if(typeof ap==='string'&&objects['obj:'+ap]?.stream)return rewriteForm(ap,resources,0);
    const dict=resolve(ap);if(!dict||typeof dict!=='object')return ap;
    const result={};for(const [key,ref]of Object.entries(dict))result[key]=await rewriteAppearance(ref,resources);return result;
  };
  for(const page of data.pages){
    const original=resolve(page.object);let node=original,raw,seen=new Set();
    while(node){raw??=node['/Resources'];const parent=node['/Parent'];if(!parent||seen.has(parent))break;seen.add(parent);node=resolve(parent);}
    const contents=resolve(original['/Contents']);
    const refs=Array.isArray(contents)?contents:original['/Contents']?[original['/Contents']]:[];
    let source='';for(const ref of refs)source+=await readStream(ref)+'\n';
    const context=await rewriteResources(raw,0,source);
    const content=rewriteTextOperators(source,context.bindings,context.graphicsFonts,ref=>used.add(ref));
    const updated={...original,'/Resources':context.resources,'/Contents':add({stream:{dict:{},data:toBase64(content)}})};
    const annotations=resolve(original['/Annots']);if(Array.isArray(annotations))updated['/Annots']=await Promise.all(annotations.map(async ref=>{const annotation=resolve(ref);return annotation?.['/AP']?add({value:{...annotation,'/AP':await rewriteAppearance(annotation['/AP'],resolve(raw)||{})}}):ref;}));
    changed['obj:'+page.object]={value:updated};
  }
  return used;
}
