function pageList(text,count){
  if(!text.trim())return Array.from({length:count},(_,i)=>i);
  const pages=[];
  for(const range of text.split(',')){
    const m=range.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if(!m||+m[1]<1||+m[1]>count||+(m[2]||m[1])>count||+(m[2]||m[1])<+m[1])throw Error('Choose valid pages between 1 and '+count+'.');
    for(let i=+m[1];i<=+(m[2]||m[1]);i++){
      if(pages.length>=500)throw Error('Select at most 500 pages.');
      pages.push(i-1);
    }
  }
  return pages;
}
function fit(page,asset,x,y,w,h){
  const scale=Math.min(w/asset.width,h/asset.height);
  const opts={x:x+(w-asset.width*scale)/2,y:y+(h-asset.height*scale)/2,width:asset.width*scale,height:asset.height*scale};
  if(asset.scaleToFit)page.drawImage(asset,opts);else page.drawPage(asset,opts);
}
async function photoJpeg(file,maxEdge,trim){
  const bitmap=await createImageBitmap(file);
  const factor=Math.min(1,maxEdge/Math.max(bitmap.width,bitmap.height));
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(bitmap.width*factor));c.height=Math.max(1,Math.round(bitmap.height*factor));
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);bitmap.close();
  if(trim){
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    let left=c.width,right=0,top=c.height,bottom=0;
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
      const i=4*(y*c.width+x);
      if(Math.min(pixels[i],pixels[i+1],pixels[i+2])<224){
        left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
      }
    }
    if(right>left&&bottom>top){
      const cropped=ctx.getImageData(left,top,right-left+1,bottom-top+1);
      c.width=cropped.width;c.height=cropped.height;ctx.putImageData(cropped,0,0);
    }
  }
  const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.85));
  if(!blob)throw Error('Image conversion failed.');
  return blob;
}
async function makeDocument(rows,mode,angle,edge,trim){
  const {PDFDocument,degrees}=PDFLib;
  const out=await PDFDocument.create();
  let placed=0,sheet;
  for(const row of rows){
    const f=row.file;
    if(f.type==='application/pdf'){
      if(['id','passport','jpg'].includes(mode))throw Error('Use photos for this layout.');
      const src=await PDFDocument.load(await f.arrayBuffer());
      const selected=pageList(row.range,src.getPageCount());
      if(!selected.length||selected.length+placed>500)throw Error('Choose 1–500 pages in total.');
      if(mode==='pdf'){
        for(const p of await out.copyPages(src,selected)){
          p.setRotation(degrees((p.getRotation().angle+angle)%360));out.addPage(p);placed++;
        }
      }else{
        const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
        const doc=await pdfjs.getDocument({data:await f.arrayBuffer(),isEvalSupported:false}).promise;
        try{
          for(const n of selected){
            const p=await doc.getPage(n+1);
            const rotation=(p.rotate+angle)%360,base=p.getViewport({scale:1,rotation});
            const viewport=p.getViewport({scale:Math.min(2,edge/Math.max(base.width,base.height)),rotation});
            const c=document.createElement('canvas');c.width=viewport.width;c.height=viewport.height;
            await p.render({canvasContext:c.getContext('2d'),viewport}).promise;
            const im=await out.embedJpg(c.toDataURL('image/jpeg',.76));
            if(mode==='small')fit(out.addPage([base.width,base.height]),im,0,0,base.width,base.height);
            else{
              const cols=mode==='four'?2:1;
              if(placed%(cols*2)===0)sheet=out.addPage([595,842]);
              fit(sheet,im,(placed%cols)*595/cols+10,(1-Math.floor(placed/cols)%2)*421+10,595/cols-20,401);
            }
            placed++;p.cleanup();
          }
        }finally{await doc.destroy()}
      }
    }else{
      if(!['pdf','id','passport','jpg'].includes(mode))throw Error('Choose PDFs for this layout.');
      const blob=await photoJpeg(f,edge,trim);
      if(mode==='jpg')return blob;
      const im=await out.embedJpg(await blob.arrayBuffer());
      if(mode==='passport'){
        const page=out.addPage([595,842]);
        for(let i=0;i<8;i++)fit(page,im,78+(i%4)*111,630-Math.floor(i/4)*140,99.21,127.56);
      }else if(mode==='id'){
        sheet??=out.addPage([595,842]);fit(sheet,im,176,610-placed*180,243,153);
      }else{
        const page=out.addPage([595,842]);fit(page,im,20,20,555,802);page.setRotation(degrees(angle));
      }
      placed++;
    }
  }
  return new Blob([await out.save()],{type:'application/pdf'});
}
function openStudio(){
  const d=panel('Printman Studio');
  el('p','Merge files in order or extract selected pages. Originals stay on this device.',d);
  const picker=el('input',null,d);picker.type='file';picker.accept='application/pdf,image/*';picker.multiple=true;
  const list=el('div',null,d),rows=[];
  function refresh(){
    list.replaceChildren();
    rows.forEach((row,i)=>{
      const card=el('div',null,list,'pm-line');
      el('strong',row.file.name,card);
      if(row.file.type==='application/pdf'){
        const r=el('input',null,card);r.placeholder='All pages or 1-3, 7, 5';r.value=row.range;r.oninput=()=>row.range=r.value;
      }
      const a=el('div',null,card,'pm-actions');
      if(i)btn('Move up',a,()=>{rows.splice(i,1);rows.splice(i-1,0,row);refresh()});
      btn('Remove',a,()=>{rows.splice(i,1);refresh()},'link-remove');
    });
  }
  const error=el('p','',d,'err');
  picker.onchange=()=>{
    const files=Array.from(picker.files);picker.value='';
    if(rows.length+files.length>10||files.some(f=>f.size>25e6)){error.textContent='Up to 10 files, each under 25 MB.';return}
    rows.push(...files.map(file=>({file,range:''})));refresh();invalidate();
  };
  function choose(label,choices){
    const l=el('label',label,d),s=el('select',null,l);
    for(const [key,label] of choices)s.add(new Option(label,key));
    return s;
  }
  const mode=choose('Output',[['pdf','Merge / extract pages / photos to PDF'],['two','2 pages per sheet'],['four','4 pages per sheet'],['small','Compress scanned PDF'],['id','ID front and back · 2 photos'],['passport','8 photo slots · 35 × 45 mm'],['jpg','Resize photo or signature · JPEG']]);
  const angle=choose('Rotate output pages',[0,90,180,270].map(n=>[n,n+'°']));
  const edge=choose('Maximum image edge',[1600,2400,1200,800,400,200].map(n=>[n,n+' px']));
  const trimLabel=el('label',null,d),trim=el('input',null,trimLabel);trim.type='checkbox';trimLabel.append(' Trim white photo margins');
  el('small','Compression and multi-page sheets flatten text. Photo slots preserve proportions. Review the result before printing.',d);
  const build=btn('Create preview',d,generate,'pri');
  const result=el('div',null,d);
  let url,version=0;
  function invalidate(){
    version++;result.replaceChildren();
    if(url)URL.revokeObjectURL(url);
    angle.disabled=['jpg','id','passport'].includes(mode.value);
  }
  d.oninput=invalidate;list.onclick=e=>{if(e.target.tagName==='BUTTON')invalidate()};
  d.addEventListener('close',invalidate);
  async function generate(){
    error.textContent='';invalidate();const current=version;
    build.disabled=true;build.textContent='Preparing…';
    try{
      if(!rows.length||(['passport','jpg'].includes(mode.value)&&rows.length!==1)||(mode.value==='id'&&rows.length!==2))throw Error('Choose the number of files required for this output.');
      if(!window.PDFLib)throw Error('Editor is loading. Retry in a moment.');
      const blob=await makeDocument([...rows],mode.value,+angle.value,+edge.value,trim.checked);
      if(current!==version||!d.open)return;
      const file=new File([blob],blob.type==='image/jpeg'?'printman.jpg':'printman.pdf',{type:blob.type});
      url=URL.createObjectURL(file);
      el('p',file.name+' · '+Math.ceil(file.size/1024)+' KB',result);
      const links=el('div',null,result,'pm-actions');
      const preview=el('a','Open preview',links);preview.href=url;preview.target='_blank';preview.rel='noopener';
      const download=el('a','Save file',links);download.href=url;download.download=file.name;
      if(file.size<=25e6&&items.length<10)btn('Add to print order',links,()=>{d.close();handleFiles([file])},'pri');
      else el('p','Reduce the file size or remove a cart item before printing.',result);
    }catch(e){error.textContent=e.message}
    finally{build.disabled=false;build.textContent='Create preview'}
  }
}
