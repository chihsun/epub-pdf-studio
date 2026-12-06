/* Static TrueType GSUB vertical alternates. vrt2 takes precedence over vert.
   Unsupported contextual lookups are rejected, never approximated. */
const presentation=new Map([
 [0x3001,0xfe11],[0x3002,0xfe12],[0xff0c,0xfe10],[0xff1a,0xfe13],
 [0xff1b,0xfe14],[0xff01,0xfe15],[0xff1f,0xfe16],[0x3016,0xfe17],
 [0x3017,0xfe18],[0x2026,0xfe19],[0x2025,0xfe30],[0x2014,0xfe31],
 [0x2013,0xfe32],[0x005f,0xfe33],[0xff08,0xfe35],[0xff09,0xfe36],
 [0x0028,0xfe35],[0x0029,0xfe36],[0x007b,0xfe37],[0x007d,0xfe38],
 [0x3014,0xfe39],[0x3015,0xfe3a],[0x3010,0xfe3b],[0x3011,0xfe3c],
 [0x300a,0xfe3d],[0x300b,0xfe3e],[0x3008,0xfe3f],[0x3009,0xfe40],
 [0x300c,0xfe41],[0x300d,0xfe42],[0x300e,0xfe43],[0x300f,0xfe44],
 [0x005b,0xfe47],[0x005d,0xfe48]
]);
export function buildVerticalGids(bytes,unicodeGids){
 try{
  if(bytes.byteLength<12)throw Error('字型標頭不完整');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=p=>v.getUint16(p),i16=p=>v.getInt16(p),u32=p=>v.getUint32(p);
  const tag=p=>String.fromCharCode(...bytes.subarray(p,p+4)),tables={};
  for(let i=0;i<u16(4);i++){const p=12+i*16,offset=u32(p+8),length=u32(p+12);if(offset+length>bytes.length)throw Error('字型表格範圍無效');tables[tag(p)]={offset,length};}
  const glyphCount=tables.maxp?u16(tables.maxp.offset+4):65536;
  const classAt=gid=>{
   if(!tables.GDEF)return 0;const base=tables.GDEF.offset,relative=u16(base+4);if(!relative)return 0;
   const offset=base+relative,format=u16(offset);
   if(format===1){const start=u16(offset+2),count=u16(offset+4);return gid>=start&&gid<start+count?u16(offset+6+(gid-start)*2):0;}
   if(format===2){for(let i=0;i<u16(offset+2);i++){const p=offset+4+i*6;if(gid>=u16(p)&&gid<=u16(p+2))return u16(p+4);}return 0;}
   throw Error('不支援的 GDEF 字形分類');
  };
  const coverage=offset=>{
   const result=[],format=u16(offset),count=u16(offset+2);
   if(format===1){for(let i=0;i<count;i++)result.push(u16(offset+4+i*2));}
   else if(format===2){for(let i=0;i<count;i++){const p=offset+4+i*6,a=u16(p),b=u16(p+2),index=u16(p+4);if(b<a)throw Error('無效的 GSUB Coverage');for(let gid=a;gid<=b;gid++)result[index+gid-a]=gid;}}
   else throw Error('不支援的 GSUB Coverage');return result;
  };
  const single=(offset,type)=>{
   if(type===7){if(u16(offset)!==1||u16(offset+2)!==1)throw Error('直排 Extension 不是單字形替換');return single(offset+u32(offset+4),1);}
   if(type!==1)throw Error('直排字形含尚未支援的情境式 GSUB');
   const format=u16(offset),glyphs=coverage(offset+u16(offset+2)),map=new Map();
   if(format===1){const delta=i16(offset+4);for(const gid of glyphs)map.set(gid,(gid+delta)&65535);}
   else if(format===2){if(u16(offset+4)!==glyphs.length)throw Error('GSUB 字形數不符');glyphs.forEach((gid,i)=>map.set(gid,u16(offset+6+i*2)));}
   else throw Error('不支援的直排 GSUB SingleSubst');
   for(const gid of map.values())if(gid>=glyphCount)throw Error('直排替換字形超出字型範圍');return map;
  };
  const lookups=[];let feature=null;
  if(tables.GSUB){
   const base=tables.GSUB.offset,features=base+u16(base+6),lookupList=base+u16(base+8),records=[];
   if(u16(base)!==1||u16(base+2)>1)throw Error('不支援的 GSUB 版本');
   if(u16(base+2)===1&&u32(base+10))throw Error('直排字形含尚未支援的可變字型 FeatureVariations');
   for(let i=0;i<u16(features);i++){const p=features+2+i*6;records.push({tag:tag(p),offset:features+u16(p+4)});}
   let active=records;
   // Select the traditional-Chinese/default language system rather than
   // concatenating unrelated script-specific vertical feature tables.
   if(u16(base+4)){
    const list=base+u16(base+4),scripts=[];
    for(let i=0;i<u16(list);i++){const p=list+2+i*6;scripts.push({tag:tag(p),offset:list+u16(p+4)});}
    active=[];
    for(const scriptTag of ['hani','DFLT','latn']){
     const script=scripts.find(s=>s.tag===scriptTag);if(!script)continue;
     const languages=[];for(let i=0;i<u16(script.offset+2);i++){const p=script.offset+4+i*6;languages.push({tag:tag(p),offset:script.offset+u16(p+4)});}
     const language=languages.find(l=>l.tag==='ZHT ')?.offset||(u16(script.offset)?script.offset+u16(script.offset):null);
     if(!language)continue;const ids=[];if(u16(language+2)!==65535)ids.push(u16(language+2));for(let i=0;i<u16(language+4);i++)ids.push(u16(language+6+i*2));
     const candidates=ids.map(id=>{if(id>=records.length)throw Error('無效的 GSUB Feature 索引');return records[id];});
     if(candidates.some(r=>r.tag==='vert'||r.tag==='vrt2')){active=candidates;break;}
    }
   }
   feature=active.some(r=>r.tag==='vrt2')?'vrt2':active.some(r=>r.tag==='vert')?'vert':null;
   const indices=[];for(const r of active.filter(r=>r.tag===feature))for(let i=0;i<u16(r.offset+2);i++){const index=u16(r.offset+4+i*2);if(!indices.includes(index))indices.push(index);}
   for(const index of indices){
    if(index>=u16(lookupList))throw Error('無效的直排 GSUB Lookup');const lookup=lookupList+u16(lookupList+2+index*2),type=u16(lookup),flag=u16(lookup+2);
    if(flag&~15)throw Error('直排 GSUB 含尚未支援的標記集合篩選旗標');
    const subtables=[];for(let i=0;i<u16(lookup+4);i++)subtables.push(single(lookup+u16(lookup+6+i*2),type));lookups.push({subtables,flag});
   }
  }
  const gidAt=cp=>(unicodeGids[cp*2]||0)*256+(unicodeGids[cp*2+1]||0),gids=unicodeGids.slice(),unavailable=new Set();let substitutions=0;
  for(let cp=0;cp<65536;cp++){
   const original=gidAt(cp);if(!original)continue;let gid=original;
   for(const {subtables,flag}of lookups){const cls=flag?classAt(gid):0;if((cls===1&&(flag&2))||(cls===2&&(flag&4))||(cls===3&&(flag&8)))continue;for(const map of subtables)if(map.has(gid)){gid=map.get(gid);break;}}
   if(gid===original&&presentation.has(cp)){const fallback=gidAt(presentation.get(cp));if(fallback&&fallback!==original)gid=fallback;else{gid=0;unavailable.add(cp);}}
   if(gid!==original&&gid)substitutions++;gids[cp*2]=gid>>8;gids[cp*2+1]=gid&255;
  }
  return {gids,unavailable,feature,substitutions};
 }catch(error){error.code='FONT_VERTICAL_UNSUPPORTED';error.message='無法確認新字型的直排字形：'+error.message;throw error;}
}
