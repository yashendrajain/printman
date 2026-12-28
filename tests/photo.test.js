const test=require('node:test'),assert=require('node:assert/strict');
const pt=require('../public/photo');
const lib=require('../public/vendor/pdf-lib.min');
test('1–25 passport photos fit A4 with trim gaps and no overlap',()=>{
  for(let n=1;n<=25;n++){
    const boxes=pt.layout(n);assert.equal(boxes.length,n);
    for(const [i,{x,y,w,h}] of boxes.entries()){
      assert.deepEqual([w,h],[35,45]);assert.ok(x>=10&&x+w<=200&&y>=10&&y+h<=287);
      for(const other of boxes.slice(i+1))assert.ok(Math.abs(x-other.x)>=w+3||Math.abs(y-other.y)>=h+3);
    }
  }
  for(const n of [-1,0,2.5,26])assert.throws(()=>pt.layout(n));
  for(const [w,h] of [[700,950],[1600,700],[1000,1000]])for(const zoom of [1,2,4]){
    const q=pt.portrait(w,h,zoom,0,h);
    assert.ok(Math.abs((q[2][0]-q[0][0])/(q[2][1]-q[0][1])-35/45)<1e-6);
    assert.ok(q.every(([x,y])=>x>=0&&x<=w&&y>=0&&y<=h+.001));
  }
});
test('crop detects a contrasting card, rejects crossed corners and handles low contrast',()=>{
  const pixels=new Uint8ClampedArray(160*100*4);
  assert.deepEqual(pt.detect(pixels,160,100,true),[[0,0],[160,0],[160,100],[0,100]]);
  for(let y=20;y<80;y++)for(let x=30;x<130;x++)pixels[(y*160+x)*4]=240;
  assert.deepEqual(pt.detect(pixels,160,100,true),[[29,19],[131,19],[131,81],[29,81]]);
  assert.deepEqual(pt.detect(pixels,160,100,false),[[27,17],[133,17],[133,83],[27,83]]);
  const q=[[15,18],[124,9],[137,76],[11,82]];
  assert.ok(pt.valid(q));assert.ok(!pt.valid([q[1],q[0],q[2],q[3]]));
  const [a,b,c,d,e,f,g,h]=pt.transform(q);
  for(const [i,[x,y]] of [[0,0],[1,0],[1,1],[0,1]].entries()){
    const t=g*x+h*y+1;
    assert.ok(Math.abs((a*x+b*y+c)/t-q[i][0])<1e-6&&Math.abs((d*x+e*y+f)/t-q[i][1])<1e-6);
  }
});
test('generated PDFs have one A4 page, correct image placements and actual-size preference',async()=>{
  const image={toBlob(cb){cb(new Blob([Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==','base64')]))}};
  for(const boxes of [pt.cards(),pt.layout(1),pt.layout(8),pt.layout(25)]){
    const blob=await pt.sheet(boxes.length===2?[image,image]:[image],boxes,lib);
    const doc=await lib.PDFDocument.load(await blob.arrayBuffer());
    assert.equal(doc.getPageCount(),1);
    assert.equal(doc.catalog.getOrCreateViewerPreferences().getPrintScaling(),'None');
    const p=doc.getPage(0);assert.ok(Math.abs(p.getWidth()*25.4/72-210)<.001);
    assert.ok(Math.abs(p.getHeight()*25.4/72-297)<.001);
    const stream=lib.decodePDFRawStream(p.node.Contents().lookup(0)).decode();
    assert.equal(Buffer.from(stream).toString().match(/ Do\b/g).length,boxes.length);
  }
});
