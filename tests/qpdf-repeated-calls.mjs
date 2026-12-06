import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {PdfWriter} from '../pdf-engine.js';
const require=createRequire(import.meta.url),factory=require('../vendor/qpdf/qpdf.js');
const q=await factory({noInitialRun:true,locateFile:name=>fileURLToPath(new URL('../vendor/qpdf/'+name,import.meta.url)),print:()=>{},printErr:()=>{}});
const w=new PdfWriter(),pages=w.reserve(),content=w.stream(new TextEncoder().encode('q Q')),page=w.add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 200 200] /Contents ${content} 0 R >>`);
w.set(pages,`<< /Type /Pages /Count 1 /Kids [${page} 0 R] >>`);const pdf=w.build(w.add(`<< /Type /Catalog /Pages ${pages} 0 R >>`),w.add('<< >>'));
q.FS.writeFile('/input',new Uint8Array(await pdf.arrayBuffer()));
const args=['--json','--json-key=qpdf',`--json-object=${content},0`,'--json-stream-data=inline','/input','/output'];
for(let i=0;i<600;i++)assert.equal(q.callMain(args),0,'repeat '+i);
assert.equal(args[0],'--json','callMain must not mutate caller argv');
const result=JSON.parse(q.FS.readFile('/output',{encoding:'utf8'}));assert(result.qpdf[1]['obj:'+content+' 0 R'].stream.data);
try{q.callMain(['--invalid-option-for-test']);}catch(error){assert.equal(error.name,'ExitStatus');}
assert.equal(q.callMain(['--check','/input']),0,'reuse after error');
console.log('PASS: 600 repeated qpdf JSON calls / stable argv / reuse after error / PDF check');
