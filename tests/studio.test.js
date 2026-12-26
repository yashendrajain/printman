const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),PDFLib=require('pdf-lib');
const ctx=new Function('PDFLib',fs.readFileSync('public/studio.js','utf8')+'\nreturn {makeDocument,pageList}')(PDFLib);
test('PDF extraction, reordering, merge, rotation and invalid ranges',async()=>{
  const pdf=await PDFLib.PDFDocument.create();
  for(const width of [100,200,300])pdf.addPage([width,400]);
  const file=new Blob([await pdf.save()],{type:'application/pdf'});
  const out=await ctx.makeDocument([{file,range:'3,1'},{file,range:'1-2'}],'pdf',90);
  const result=await PDFLib.PDFDocument.load(await out.arrayBuffer());
  assert.deepEqual(result.getPages().map(p=>p.getWidth()),[300,100,100,200]);
  assert.equal(result.getPage(0).getRotation().angle,90);
  assert.throws(()=>ctx.pageList('1-4',3));
  assert.throws(()=>ctx.pageList('0',3));
});
