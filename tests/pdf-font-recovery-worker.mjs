import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {PdfWriter} from '../pdf-engine.js';
import {makeToUnicode} from '../pdf-font-core.js';
const require=createRequire(import.meta.url),factory=require('../vendor/qpdf/qpdf.js');
const qpdf=await factory({noInitialRun:true,locateFile:name=>fileURLToPath(new URL('../vendor/qpdf/'+name,import.meta.url)),print:()=>{},printErr:()=>{}});
let handler,reply;
const self={addEventListener:(_,fn)=>{handler=fn;},postMessage:m=>{if(m.type!=='progress')reply(m);}};
const source=await readFile(new URL('../pdf-font.worker.js',import.meta.url),'utf8');
new Function('importScripts','self','initQpdf','runQpdf','qpdf','cleanup','assertPdf','loadModule',source.replace(/\bimport\(/g,'loadModule('))(
  ()=>{},self,async()=>qpdf,args=>{try{return {exitCode:qpdf.callMain(args),stdout:'',stderr:''};}catch(e){return {exitCode:e.status??1,stderr:String(e)};}},qpdf,
  paths=>{for(const path of paths)try{qpdf.FS.unlink(path);}catch{}},()=>{},path=>import(new URL('../'+path.replace(/^\.\//,''),import.meta.url)));
const send=data=>new Promise((resolve,reject)=>{reply=m=>m.type==='error'?reject(Error(m.message)):resolve(m);handler({data});});
if(process.argv.includes('--real')){
  const directory='D:/Download/PageSnap Library/臺南市圖-HyRead-tnml/20261118',results=[];
  for(const name of await readdir(directory)){if(!name.endsWith('.pdf'))continue;
    const bytes=await readFile(directory+'/'+name),info=await send({type:'font-inspect',buffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
    const recovered=info.fonts.filter(f=>f.reason.includes('同份 PDF'));
    results.push({file:name,pages:info.pages,recovered:recovered.map(f=>({ref:f.ref,name:f.name,reason:f.reason}))});
    console.log(JSON.stringify({file:name,pages:info.pages,newlyRecovered:recovered.length}));
  }
  await mkdir(new URL('../dev-artifacts/font-analysis/',import.meta.url),{recursive:true});
  await writeFile(new URL('../dev-artifacts/font-analysis/tnml-v1.7.21-recovery.json',import.meta.url),JSON.stringify({version:'1.7.21',inspectionOnly:true,results},null,2));
}else{
  const w=new PdfWriter(),pages=w.reserve();
  const program=w.stream(new Uint8Array([0,1,0,0])),copy=w.stream(new Uint8Array([0,1,0,0]));
  const descriptor=id=>w.add(`<< /Type /FontDescriptor /FontName /Test /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 800 /StemV 80 /FontFile2 ${id} 0 R >>`);
  const child=id=>w.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Test /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor(id)} 0 R /CIDToGIDMap /Identity /DW 1000 >>`);
  const uc=w.stream(new TextEncoder().encode(makeToUnicode([[1,'中']])));
  const donor=w.add(`<< /Type /Font /Subtype /Type0 /BaseFont /Donor /Encoding /Identity-H /DescendantFonts [${child(program)} 0 R] /ToUnicode ${uc} 0 R >>`);
  const target=w.add(`<< /Type /Font /Subtype /Type0 /BaseFont /DifferentName /Encoding /Identity-H /DescendantFonts [${child(copy)} 0 R] >>`);
  const content=w.stream(new TextEncoder().encode('BT /F 20 Tf 20 100 Td <00010002> Tj ET'));
  const page=w.add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F ${target} 0 R /D ${donor} 0 R >> >> /Contents ${content} 0 R >>`);
  w.set(pages,`<< /Type /Pages /Count 1 /Kids [${page} 0 R] >>`);
  const blob=w.build(w.add(`<< /Type /Catalog /Pages ${pages} 0 R >>`),w.add('<< >>'));
  const info=await send({type:'font-inspect',buffer:await blob.arrayBuffer()});
  assert(info.fonts.find(f=>f.ref===target+' 0 R').reason.includes('同份 PDF'));
  const fontBytes=await readFile(new URL('../fonts/reading-ming.ttf',import.meta.url)),gids=new Uint8Array(131072);gids[0x4e2d*2+1]=1;
  const options={type:'font-replace',refs:[target+' 0 R'],maps:{[target+' 0 R']:[[1,'wrong',1000],[2,'also-wrong',1000]]},font:{bytes:fontBytes,gids,ascent:800,descent:-200}};
  await assert.rejects(send({...options,scope:'all',missingPolicy:'stop'}),/缺少 1 個使用字元/);
  const output=await send({...options,scope:'common',missingPolicy:'stop'});
  assert.equal(output.replacedCount,1);assert.equal(output.preservedCodeCount,1);
  qpdf.FS.writeFile('/result',new Uint8Array(output.buffer));
  assert.equal(qpdf.callMain(['--json','--json-stream-data=inline','/result','/result.json']),0);
  const objects=JSON.parse(qpdf.FS.readFile('/result.json',{encoding:'utf8'})).qpdf[1];
  const streams=Object.values(objects).filter(o=>o.stream?.data&&!o.stream.dict['/Filter']).map(o=>atob(o.stream.data));
  assert(streams.some(s=>s.includes('<0001> <4e2d>')),'proven Unicode replaces scanner guess');
  assert(streams.some(s=>s.includes('0002')&&s.includes('Tj')),'unknown code retained in original content');
  console.log('PASS: worker/qpdf inspection / identical bytes in different streams / donor Unicode overrides scanner guess / unknown preserved / all-mode stop / output PDF check');
}
