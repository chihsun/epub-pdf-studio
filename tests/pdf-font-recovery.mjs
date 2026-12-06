import assert from 'node:assert/strict';
import {recoverDocumentMappings,recoveredUsage} from '../pdf-font-recovery.js';
import {makeToUnicode} from '../pdf-font-core.js';
const objects={};
const resolve=x=>typeof x==='string'?objects[x]:x;
function font(file,map,encoding='/Identity-H',gid='/Identity'){
  return {'/Subtype':'/Type0','/Encoding':encoding,'/ToUnicode':map,'/DescendantFonts':[{'/Subtype':'/CIDFontType2','/FontDescriptor':{'/FontFile2':file},'/CIDToGIDMap':gid,'/CIDSystemInfo':{'/Registry':'u:Adobe','/Ordering':'u:Identity'}}]};
}
const fingerprints=new Map([['1 0 R','identical-bytes'],['2 0 R','identical-bytes'],['3 0 R','different-bytes'],['4 0 R','gid-a'],['5 0 R','gid-b']]);
const maps={'10 0 R':makeToUnicode([[1,'中'],[2,'文']]),'11 0 R':makeToUnicode([[1,'英']]),'12 0 R':'unsupported usecmap'};
const donor=font('1 0 R','10 0 R'),target=font('2 0 R',undefined,'/Identity-V');
const recover=fonts=>recoverDocumentMappings(fonts,{resolve,fingerprints,readUnicode:ref=>maps[ref]});
let result=recover([['donor',donor],['target',target]]);
assert.equal(result.get('target').map.get(1),0x4e2d);assert.deepEqual(result.get('target').donors,['donor']);
assert.deepEqual(recoveredUsage([[1,'fake',999],[7,'guess',1000]],result.get('target')),{entries:[[1,'中',999]],unknown:[[7,'guess',1000]]});
assert.equal(recover([['donor',donor],['target',font('3 0 R')]]).size,0,'different embedded bytes');
assert.equal(recover([['donor',font('1 0 R','10 0 R','/Identity-H','4 0 R')],['target',font('2 0 R',undefined,'/Identity-H','5 0 R')]]).size,0,'different CIDToGIDMap');
assert.equal(recover([['donor',donor],['conflict',font('2 0 R','11 0 R')],['target',target]]).size,0,'conflicting donors');
assert.equal(recover([['donor',donor],['invalid',font('2 0 R','12 0 R')],['target',target]]).size,0,'unreadable donor prevents uncertain recovery');
assert.equal(recover([['donor',donor],['target',{...target,'/Encoding':'/Custom'}]]).size,0,'unproven encoding');
assert.equal(recover([['donor',donor],['target',font('9 0 R')]]).size,0,'missing fingerprint');
assert.equal(target['/ToUnicode'],undefined,'source objects unchanged');
console.log('PASS: same-document recovery / byte identity / H-V CID equivalence / partial usage / conflict, encoding and glyph-map guards');
