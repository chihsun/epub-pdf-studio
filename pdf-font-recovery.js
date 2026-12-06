/* Same-document proof only: identical embedded bytes and code-to-glyph mapping.
   Names, subset prefixes and similar-looking outlines are never evidence. */
import {parseUnicodeMap} from './pdf-font-core.js';
export function recoveryIdentity(font,resolve){
  if(font?.['/Subtype']!=='/Type0'||!['/Identity-H','/Identity-V'].includes(font['/Encoding']))return null;
  const child=resolve(resolve(font['/DescendantFonts'])?.[0]);
  if(!['/CIDFontType0','/CIDFontType2'].includes(child?.['/Subtype']))return null;
  const descriptor=resolve(child['/FontDescriptor']);
  const program=descriptor?.['/FontFile2']||descriptor?.['/FontFile3'];
  if(!/^\d+ \d+ R$/.test(program||''))return null;
  const gid=child['/CIDToGIDMap'];
  if(child['/Subtype']==='/CIDFontType2'&&gid!==undefined&&gid!=='/Identity'&&!/^\d+ \d+ R$/.test(gid))return null;
  const info=resolve(child['/CIDSystemInfo']);
  if(!info||typeof info['/Registry']!=='string'||typeof info['/Ordering']!=='string')return null;
  return {program,gid:child['/Subtype']==='/CIDFontType2'?(gid||'/Identity'):'/CFF-CID',subtype:child['/Subtype'],registry:info['/Registry'],ordering:info['/Ordering']};
}
export function recoverDocumentMappings(fonts,{resolve,fingerprints,readUnicode}){
  const groups=new Map(),result=new Map();
  for(const [ref,font]of fonts){
    const id=recoveryIdentity(font,resolve);if(!id)continue;
    const program=fingerprints.get(id.program),gid=id.gid.endsWith(' R')?fingerprints.get(id.gid):id.gid;
    if(!program||!gid)continue;
    const key=JSON.stringify([id.subtype,program,gid,id.registry,id.ordering]);
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push({ref,font});
  }
  for(const group of groups.values()){
    const merged=new Map(),donors=[];let conflict=false;
    for(const {ref,font}of group){
      if(!font['/ToUnicode'])continue;
      let map;try{map=parseUnicodeMap(readUnicode(font['/ToUnicode']),2);}catch{conflict=true;continue;}
      donors.push(ref);
      for(const [code,cp]of map){if(merged.has(code)&&merged.get(code)!==cp)conflict=true;merged.set(code,cp);}
    }
    if(conflict||!merged.size)continue;
    for(const {ref,font}of group)if(!font['/ToUnicode'])result.set(ref,{map:new Map(merged),donors:[...donors]});
  }
  return result;
}
export function recoveredUsage(entries,recovery){
  return {entries:entries.filter(([code])=>recovery.map.has(code)).map(([code,,width])=>[code,String.fromCodePoint(recovery.map.get(code)),width]),unknown:entries.filter(([code])=>!recovery.map.has(code))};
}
