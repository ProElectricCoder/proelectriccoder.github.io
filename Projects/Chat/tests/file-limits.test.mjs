// Checks the limits on files received from peers. Run: node Projects/Chat/tests/file-limits.test.mjs
const { acceptFileMeta, acceptFileChunk, inflateLimit, MAX_INCOMING } = await import('../App/modules/file-limits.js');
const { gzip, gunzip } = await import('../App/modules/compress.js');
let bad=0; const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m); if(!c)bad++;};
const files=new Map();
ok(acceptFileMeta(files,{id:'a',chunks:3})!==null,'honest meta accepted');
ok(acceptFileMeta(files,{id:'a',chunks:-1})===null && acceptFileMeta(files,{id:'a',chunks:1e9})===null && acceptFileMeta(files,{id:'a',chunks:1.5})===null && acceptFileMeta(files,{id:'a',chunks:'3'})===null,'negative, huge, fractional and string chunk counts rejected');
ok(acceptFileMeta(files,{id:{},chunks:1})===null && acceptFileMeta(files,{id:'x'.repeat(101),chunks:1})===null,'bad ids rejected');
const full=new Map(); for(let i=0;i<MAX_INCOMING;i++) full.set('f'+i,{});
ok(acceptFileMeta(full,{id:'new',chunks:1})===null && acceptFileMeta(full,{id:'f0',chunks:1})!==null,'new transfer refused when the limit is reached; existing id can restart');
const e=acceptFileMeta(new Map(),{id:'a',chunks:2});
ok(acceptFileChunk(e,{data:'abc'})&&acceptFileChunk(e,{data:'def'})&&!acceptFileChunk(e,{data:'ghi'}),'chunks beyond the declared count are refused');
ok(!acceptFileChunk(acceptFileMeta(new Map(),{id:'a',chunks:5}),{data:'x'.repeat(70000)})&&!acceptFileChunk(acceptFileMeta(new Map(),{id:'a',chunks:5}),{data:{}}),'oversized and non-string chunks refused');
ok(inflateLimit({origSize:1000})===2024 && inflateLimit({})===500*1024*1024 && inflateLimit({origSize:1e15})===500*1024*1024 && inflateLimit({origSize:-5})===500*1024*1024,'inflate limit follows the declared size, capped');
// real round trip and bomb
const data=new Uint8Array(1e6).map((_,i)=>i*7%251);
const rt=new Uint8Array(await gunzip(await gzip(data.buffer), inflateLimit({origSize:data.length})));
ok(rt.length===data.length && rt.every((v,i)=>v===data[i]),'honest file round-trips under its declared limit');
const bomb=await gzip(new Uint8Array(200*1024*1024).buffer);  // 200 MB of zeros -> a few hundred KB
let threw=false; try{ await gunzip(bomb, inflateLimit({origSize:1000})); }catch{ threw=true; }
ok(bomb.byteLength<1024*1024 && threw,`${(bomb.byteLength/1024).toFixed(0)} KB gzip declaring 1 KB is stopped instead of expanding to 200 MB`);
console.log(bad?bad+' failed':'All passed'); process.exit(bad?1:0);
