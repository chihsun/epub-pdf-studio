/* Keep the outer Type3 encoding, widths and FontMatrix. Replace only proven
   glyph programs with embedded-font text, avoiding text-state/TJ changes. */
import {glyphCode} from './pdf-font-core.js';
export function type3GlyphBounds(bytes,gids){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),tables={};
 for(let i=0;i<v.getUint16(4);i++){const p=12+i*16;tables[String.fromCharCode(...bytes.subarray(p,p+4))]=v.getUint32(p+8);}
 if(!tables.head||!tables.loca||!tables.glyf)throw Error('新字型缺少 TrueType 字形邊界資料');
 const scale=1000/v.getUint16(tables.head+18),long=v.getInt16(tables.head+50)!==0,cache=new Map();
 return unicode=>{
  const cp=glyphCode(unicode),gid=(gids[cp*2]||0)*256+(gids[cp*2+1]||0);if(cache.has(gid))return cache.get(gid);
  const a=long?v.getUint32(tables.loca+gid*4):v.getUint16(tables.loca+gid*2)*2,b=long?v.getUint32(tables.loca+(gid+1)*4):v.getUint16(tables.loca+(gid+1)*2)*2;
  const bounds=a===b?[0,0,0,0]:[2,4,6,8].map(offset=>v.getInt16(tables.glyf+a+offset)*scale);
  cache.set(gid,bounds);return bounds;
 };
}
export function type3Support(font,resolve=x=>x){
 if(!/^\d+ \d+ R$/.test(font['/ToUnicode']||''))return {supported:false,reason:'Type3 缺少可讀取的 ToUnicode 對應表'};
 const matrix=resolve(font['/FontMatrix']),widths=resolve(font['/Widths']);
 if(!Array.isArray(matrix)||matrix.length!==6||!matrix.every(Number.isFinite)||matrix[0]<=0||matrix[1]!==0||matrix[2]!==0||matrix[3]===0)return {supported:false,reason:'Type3 字型矩陣含尚未支援的旋轉／斜切'};
 if(!Array.isArray(widths)||!widths.every(Number.isFinite))return {supported:false,reason:'Type3 缺少有效的原始字寬'};
 return {supported:true,reason:'Type3 已有對應表，保留字寬與字型矩陣'};
}

export async function replaceType3Programs(font,entries,targetRef,{resolve,add,readStream,glyphBounds}){
 const support=type3Support(font,resolve);if(!support.supported)throw Error(support.reason);
 const matrix=resolve(font['/FontMatrix']),widths=resolve(font['/Widths']),encoding=resolve(font['/Encoding']);
 if(!encoding||typeof encoding!=='object'||!Array.isArray(resolve(encoding['/Differences'])))throw Error('Type3 暫只支援明確的 Differences 字元編碼');
 const differences=resolve(encoding['/Differences']),names=new Map();let code=0;
 for(const value of differences){if(Number.isInteger(value)){code=value;continue;}if(typeof value!=='string'||!value.startsWith('/'))throw Error('Type3 字元編碼無效');names.set(code++,value);}
 const originalProcs=resolve(font['/CharProcs']);if(!originalProcs)throw Error('Type3 缺少 CharProcs');
 const resources={...resolve(font['/Resources'])},fonts={...resolve(resources['/Font'])};
 let targetName='/StudioType3Replacement';while(Object.hasOwn(fonts,targetName))targetName+='x';fonts[targetName]=targetRef;resources['/Font']=fonts;
 const procs={...originalProcs},newDifferences=[...differences],first=font['/FirstChar']??0;
 const number='[+-]?(?:\\d+\\.?\\d*|\\.\\d+)',header=new RegExp(`^\\s*(${number})\\s+(${number})\\s+(?:${number})\\s+(?:${number})\\s+(?:${number})\\s+(?:${number})\\s+d1\\b`);
 const stream=text=>add({stream:{dict:{},data:btoa(text)}});
 for(const [code,unicode]of entries){
  const oldName=names.get(code),width=widths[code-first];if(!oldName||!Object.hasOwn(procs,oldName)||!Number.isFinite(width))throw Error(`Type3 字元 ${code} 缺少原始字形或字寬`);
  const source=(await readStream(procs[oldName])).replace(/%[^\r\n]*/g,''),match=header.exec(source);
  if(!match||Number(match[2])!==0||Math.abs(Number(match[1])-width)>.01)throw Error('Type3 暫只替換 d1 單色字形，且需與原字寬一致');
  // Preserve initial per-glyph graphics states (opacity, blend mode, etc.).
  const prefix=/^((?:\s*\/[^\s<>\[\]()]+\s+gs\b)*)/.exec(source.slice(match[0].length))[1];
  let newName='/StudioGlyph'+code;while(Object.hasOwn(procs,newName))newName+='x';
  let bounds=glyphBounds?glyphBounds(unicode):[-1000,-2000,2000,2000];
  if(matrix[3]<0)bounds=[bounds[0],-bounds[3],bounds[2],-bounds[1]];
  // Use real glyph bounds, with a small hinting margin, instead of inflating
  // Type3 line boxes to several em when readers repair the source FontBBox.
  bounds=bounds.map((n,i)=>Number((n+(i<2?-100:100)).toFixed(5)));
  const program=`${width} 0 ${bounds.join(' ')} d1\n${prefix}\nq\n1 0 0 ${matrix[3]<0?-1:1} 0 0 cm\nBT\n${targetName} 1000 Tf\n0 Tc 0 Tw 100 Tz 0 Ts 0 Tr\n1 0 0 1 0 0 Tm\n<${glyphCode(unicode).toString(16).padStart(4,'0')}> Tj\nET\nQ\n`;
  procs[newName]=stream(program);newDifferences.push(code,newName);
 }
 return {...font,'/Resources':resources,'/CharProcs':procs,'/Encoding':{...encoding,'/Differences':newDifferences}};
}
