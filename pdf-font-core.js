/* Strict two-byte Identity-H ToUnicode reader. Never guess an encoding. */
export function parseUnicodeMap(source,codeBytes=2){
  source=source.replace(/%[^\r\n]*/g,'');
  if(/usecmap/.test(source))throw Error('不支援繼承式 ToUnicode');
  const map=new Map();
  const put=(code,text)=>{
    if(!new RegExp(`^[\\da-f]{${codeBytes*2}}$`,'i').test(code)||!/^[\da-f]{4}$/i.test(text))throw Error('不支援的字元編碼或複合字元對應');
    const cid=parseInt(code,16),cp=parseInt(text,16);
    if(cp>=0xd800&&cp<=0xdfff)throw Error('暫不支援增補平面字元');
    if(map.has(cid)&&map.get(cid)!==cp)throw Error('ToUnicode 對應衝突');
    map.set(cid,cp);
  };
  for(const block of source.matchAll(/(\d+)\s+beginbf(char|range)([\s\S]*?)endbf\2/g)){
    const tokens=block[3].match(/<[\da-f]+>|\[|\]|\S+/gi)||[];
    let i=0,count=0;
    const hex=()=>{const token=tokens[i++];if(!/^<[\da-f]+>$/i.test(token||''))throw Error('無效的 ToUnicode');return token.slice(1,-1);};
    while(i<tokens.length){
      const start=hex();
      if(block[2]==='char')put(start,hex());
      else{
        const end=hex(),a=parseInt(start,16),b=parseInt(end,16);
        if(start.length!==codeBytes*2||end.length!==codeBytes*2||b<a||b>=256**codeBytes)throw Error('無效的 ToUnicode 範圍');
        if(tokens[i]==='['){i++;for(let cid=a;cid<=b;cid++)put(cid.toString(16).padStart(codeBytes*2,'0'),hex());if(tokens[i++]!==']')throw Error('無效的 ToUnicode 陣列');}
        else{const first=hex();if(first.length!==4||parseInt(first,16)+b-a>65535)throw Error('不支援的 Unicode 範圍');for(let cid=a;cid<=b;cid++)put(cid.toString(16).padStart(codeBytes*2,'0'),(parseInt(first,16)+cid-a).toString(16).padStart(4,'0'));}
      }
      count++;
    }
    if(count!==Number(block[1]))throw Error('ToUnicode 項目數不符');
  }
  if(!map.size)throw Error('找不到可用的 ToUnicode 對應');
  return map;
}

export function glyphCode(unicode){
  const ligatures={ff:0xfb00,fi:0xfb01,fl:0xfb02,ffi:0xfb03,ffl:0xfb04};
  const chars=[...unicode];const cp=chars.length===1?unicode.codePointAt(0):ligatures[unicode];
  if(cp===undefined||cp>65535||(cp>=0xd800&&cp<=0xdfff)){const error=Error(`暫不支援此字元的字形：${unicode}`);error.code='FONT_UNSUPPORTED_GLYPH';throw error;}
  return cp;
}

export function makeToUnicode(entries,codeBytes=2){
  const hex=(n,digits)=>n.toString(16).padStart(digits,'0');
  let text=`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /StudioUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<${'00'.repeat(codeBytes)}> <${'FF'.repeat(codeBytes)}>\nendcodespacerange\n`;
  for(let i=0;i<entries.length;i+=100){const chunk=entries.slice(i,i+100);text+=`${chunk.length} beginbfchar\n`+chunk.map(([code,unicode])=>`<${hex(code,codeBytes*2)}> <${Array.from({length:unicode.length},(_,i)=>hex(unicode.charCodeAt(i),4)).join('')}>`).join('\n')+'\nendbfchar\n';}
  return text+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
}

export function replacementGids(map,unicodeGids){
  let maxCid=0;for(const cid of map.keys())maxCid=Math.max(maxCid,cid);
  const bytes=new Uint8Array((maxCid+1)*2),missing=[];
  for(const [cid,cp] of map){
    const hi=unicodeGids[cp*2]||0,lo=unicodeGids[cp*2+1]||0;
    if(!hi&&!lo)missing.push(cp);
    bytes[cid*2]=hi;bytes[cid*2+1]=lo;
  }
  if(missing.length){const error=Error(`新字型缺少 ${missing.length} 個對應字元：${[...new Set(missing)].slice(0,12).map(cp=>String.fromCodePoint(cp)+' (U+'+cp.toString(16).toUpperCase()+')').join('、')}`);error.code='FONT_MISSING_GLYPHS';error.missing=[...new Set(missing)];throw error;}
  return bytes;
}
