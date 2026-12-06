import assert from 'node:assert/strict';
import {buildVerticalGids} from '../pdf-font-vertical.js';
function font({vrt2=true,flags=0}={}){
 const b=new Uint8Array(256),v=new DataView(b.buffer),u16=(p,x)=>v.setUint16(p,x),u32=(p,x)=>v.setUint32(p,x),tag=(p,s)=>[...s].forEach((c,i)=>b[p+i]=c.charCodeAt(0));
 u32(0,0x10000);u16(4,2);tag(12,'GSUB');u32(20,44);u32(24,160);tag(28,'maxp');u32(36,240);u32(40,6);u32(240,0x10000);u16(244,100);
 const base=44,f=base+10,l=base+36;u16(base,1);u16(base+6,10);u16(base+8,36);
 u16(f,2);tag(f+2,'vert');u16(f+6,14);tag(f+8,vrt2?'vrt2':'xxxx');u16(f+12,20);
 u16(f+16,1);u16(f+18,0);u16(f+22,1);u16(f+24,1);
 u16(l,2);u16(l+2,6);u16(l+4,28);
 let p=l+6;u16(p,1);u16(p+2,flags);u16(p+4,1);u16(p+6,8);
 let s=p+8;u16(s,2);u16(s+2,8);u16(s+4,1);u16(s+6,11);u16(s+8,1);u16(s+10,1);u16(s+12,10);
 p=l+28;u16(p,7);u16(p+2,flags);u16(p+4,1);u16(p+6,8);s=p+8;
 u16(s,1);u16(s+2,1);u32(s+4,8);s+=8;u16(s,1);u16(s+2,6);u16(s+4,2);u16(s+6,2);u16(s+8,1);u16(s+10,10);u16(s+12,10);u16(s+14,0);
 return b;
}
const gids=new Uint8Array(131072),set=(cp,gid)=>{gids[cp*2]=gid>>8;gids[cp*2+1]=gid&255;},at=(map,cp)=>map[cp*2]*256+map[cp*2+1];
set(0x3001,10);set(0x4e2d,20);set(0x3002,30);set(0xfe12,31);set(0x300c,40);
let result=buildVerticalGids(font(),gids);assert.equal(result.feature,'vrt2');assert.equal(at(result.gids,0x3001),12);assert.equal(at(result.gids,0x4e2d),20);assert.equal(at(result.gids,0x3002),31);assert(result.unavailable.has(0x300c));assert.equal(at(result.gids,0x300c),0);assert.equal(at(gids,0x300c),40);
result=buildVerticalGids(font({vrt2:false}),gids);assert.equal(result.feature,'vert');assert.equal(at(result.gids,0x3001),11);
const scripted=font(),sv=new DataView(scripted.buffer);sv.setUint16(48,104);sv.setUint16(148,1);scripted.set(new TextEncoder().encode('hani'),150);sv.setUint16(154,8);sv.setUint16(156,4);sv.setUint16(158,0);sv.setUint16(160,0);sv.setUint16(162,65535);sv.setUint16(164,1);sv.setUint16(166,0);
result=buildVerticalGids(scripted,gids);assert.equal(result.feature,'vert');assert.equal(at(result.gids,0x3001),11,'respect the active hani language features rather than global vrt2');
assert.equal(at(buildVerticalGids(font({flags:8}),gids).gids,0x3001),12,'IgnoreMarks is safe for unclassified glyphs');
const marked=new Uint8Array(320),original=font({flags:8});marked.set(original.subarray(0,44));marked.set(original.subarray(44,204),60);marked.set(original.subarray(240,246),256);const mv=new DataView(marked.buffer);mv.setUint16(4,3);mv.setUint32(20,60);mv.setUint32(36,256);marked.set(new TextEncoder().encode('GDEF'),44);mv.setUint32(52,272);mv.setUint32(56,20);mv.setUint32(272,0x10000);mv.setUint16(276,12);mv.setUint16(284,1);mv.setUint16(286,10);mv.setUint16(288,1);mv.setUint16(290,3);
const markedGids=gids.slice();markedGids[0x4e2d*2]=0;markedGids[0x4e2d*2+1]=10;assert.equal(at(buildVerticalGids(marked,markedGids).gids,0x4e2d),10,'GDEF mark glyph is excluded by IgnoreMarks');
assert.throws(()=>buildVerticalGids(font({flags:16}),gids),e=>e.code==='FONT_VERTICAL_UNSUPPORTED');
assert.throws(()=>buildVerticalGids(new Uint8Array(7),gids),e=>e.code==='FONT_VERTICAL_UNSUPPORTED');
console.log('PASS: vrt2 precedence / script features / GDEF IgnoreMarks / SingleSubst and Extension / Coverage / presentation fallback / unsafe punctuation rejected');
