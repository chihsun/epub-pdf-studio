const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
 const url=file=>pathToFileURL(path.resolve(file));
 const limits=await import(url('epub-limits.js'));
 for(const size of [250*1024*1024,251*1024*1024,limits.MAX_EPUB_FILE_BYTES])limits.assertEpubFileSize(size);
 assert.throws(()=>limits.assertEpubFileSize(limits.MAX_EPUB_FILE_BYTES+1),/1 GB/);
 limits.assertEpubExpandedSize(601*1024*1024);
 limits.assertEpubExpandedSize(limits.MAX_EPUB_UNCOMPRESSED_BYTES);
 assert.throws(()=>limits.assertEpubExpandedSize(limits.MAX_EPUB_UNCOMPRESSED_BYTES+1),/2 GB/);
 const {inspectEpub}=await import(url('epub-reader.js'));
 const {inspectFixedLayoutEpub}=await import(url('epub-image-optimizer.js'));
 for(const inspect of [inspectEpub,inspectFixedLayoutEpub]){
  let loads=0;global.JSZip={loadAsync:async()=>{loads++;throw Error('ZIP_REACHED');}};
  await assert.rejects(inspect({name:'large.epub',size:300*1024*1024}),/ZIP_REACHED/);
  assert.equal(loads,1,'large EPUB reaches ZIP loader');
  await assert.rejects(inspect({name:'large.epub',size:limits.MAX_EPUB_FILE_BYTES+1}),/1 GB/);
  assert.equal(loads,1,'oversized EPUB rejected before ZIP load');
  global.JSZip={loadAsync:async()=>({files:{huge:{_data:{uncompressedSize:limits.MAX_EPUB_UNCOMPRESSED_BYTES+1}}}})};
  await assert.rejects(inspect({name:'expanded.epub',size:100}),/2 GB/);
 }
 console.log('PASS: shared boundaries, both EPUB paths accept >250 MB, reject >1 GB before ZIP load, reject >2 GB expanded (synthetic sizes; no large allocations)');
})().catch(e=>{console.error('FAIL: '+e.message);process.exitCode=1});
