// All image processing runs locally. Coordinates are in oriented source pixels.
const PhotoTools=(()=>{
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function valid(q){
    return q.every(([x,y],i)=>{
      const [a,b]=q[(i+1)%4],[c,d]=q[(i+2)%4];
      return (a-x)*(d-y)-(b-y)*(c-x)>16&&dist([x,y],[a,b])>5;
    });
  }
  // Estimate a flat background from border samples. Isolate the largest foreground island.
  function detect(data,w,h,card){
    const border=[],seen=new Uint8Array(w*h);
    for(let i=0;i<w*h;i++)if(i<w||i>=w*(h-1)||i%w===0||i%w===w-1)border.push(i);
    function median(values){return values.sort((a,b)=>a-b)[Math.floor(values.length/2)]}
    const rgb=[0,1,2].map(k=>median(border.map(i=>data[i*4+k])));
    const delta=i=>Math.max(Math.abs(data[i*4]-rgb[0]),Math.abs(data[i*4+1]-rgb[1]),Math.abs(data[i*4+2]-rgb[2]));
    const noise=median(border.map(delta));
    const full=rect(0,0,w,h);
    if(noise>48)return full;
    for(let i=0;i<w*h;i++)seen[i]=delta(i)>Math.max(20,noise*3)?1:0;
    let largest=[];
    for(let i=0;i<w*h;i++){
      if(!seen[i])continue;
      const island=[i];seen[i]=0;
      for(let j=0;j<island.length;j++){
        const n=island[j];
        for(const k of [n-w,n+w,n-1,n+1])if(seen[k]&&Math.abs(n%w-k%w)<=1){seen[k]=0;island.push(k)}
      }
      if(island.length>largest.length)largest=island;
    }
    if(largest.length<w*h*.08)return full;
    let l=w,r=0,t=h,b=0;
    const q=full.map(()=>[0,0]),score=[Infinity,Infinity,Infinity,Infinity];
    for(const i of largest){
      const x=i%w,y=Math.floor(i/w);
      l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1);
      [x+y,y-x,-x-y,x-y].forEach((s,k)=>{
        if(s<score[k]){score[k]=s;q[k]=[x+Number(k===1||k===2),y+Number(k>1)]}
      });
    }
    if(card){
      if(!valid(q)||largest.length<(r-l)*(b-t)*.45)return full;
      return q.map(([x,y],k)=>[clamp(x+(k===1||k===2?1:-1),0,w),clamp(y+(k>1?1:-1),0,h)]);
    }
    // Include detached details such as hair, and leave a small margin.
    for(let i=0;i<w*h;i++)if(delta(i)>Math.max(25,noise*4)){
      const x=i%w,y=Math.floor(i/w);
      l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1);
    }
    l=Math.max(0,l-3);t=Math.max(0,t-3);
    return rect(l,t,Math.min(w,r+3)-l,Math.min(h,b+3)-t);
  }
  function portrait(w,h,zoom=1,cx=w/2,cy=h/2){
    const width=Math.min(w,h*35/45)/zoom,height=width*45/35;
    return rect(clamp(cx-width/2,0,w-width),clamp(cy-height/2,0,h-height),width,height);
  }
  function layout(count){
    if(!Number.isInteger(count)||count<1||count>25)throw Error('Choose 1 to 25 photos.');
    const cols=Math.min(count,5),rows=Math.ceil(count/cols);
    return Array.from({length:count},(_,i)=>({x:(210-cols*38+3)/2+i%cols*38,y:(297-rows*48+3)/2+Math.floor(i/cols)*48,w:35,h:45,source:0}));
  }
  const cards=()=>[0,1].map(source=>({x:62.2,y:40+source*68,w:85.6,h:54,source}));
  const canvas=(w,h)=>{
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c;
  };
  function draw(ctx,im,...args){
    ctx.fillStyle='#fff';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
    ctx.imageSmoothingQuality='high';ctx.drawImage(im,...args);
  }
  async function read(file){
    if(file.size>25e6)throw Error('Choose a photo under 25 MB.');
    if(file.type==='image/svg+xml')throw Error('Choose a camera photo, JPG or PNG.');
    const im=await createImageBitmap(file).catch(()=>{throw Error('Cannot open this photo. Try JPG or PNG.')});
    try{
      const k=Math.min(1,3000/Math.max(im.width,im.height));
      const c=canvas(im.width*k,im.height*k);
      if(Math.min(c.width,c.height)<12)throw Error('Choose a larger photo.');
      draw(c.getContext('2d'),im,0,0,c.width,c.height);return c;
    }finally{im.close()}
  }
  function automatic(src,mode){
    const w=src.width,h=src.height;
    if(mode==='passport')return portrait(w,h);
    const scale=Math.min(1,360/Math.max(w,h)),c=canvas(w*scale,h*scale),ctx=c.getContext('2d');
    draw(ctx,src,0,0,c.width,c.height);
    return detect(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height,mode==='card')
      .map(([x,y])=>[x*w/c.width,y*h/c.height]);
  }
  // Projective mapping from a unit square to four user-selected card corners.
  function transform([[x,y],[a,b],[c,d],[e,f]]){
    const dx=a-c,dy=b-d,ex=e-c,ey=f-d,sx=x-a+c-e,sy=y-b+d-f;
    const det=dx*ey-ex*dy,g=(sx*ey-ex*sy)/det,h=(dx*sy-sx*dy)/det;
    return [a-x+g*a,e-x+h*e,x,b-y+g*b,f-y+h*f,y,g,h];
  }
  function crop(src,q,mode){
    if(!valid(q))throw Error('Move the corners apart.');
    if(mode!=='card'){
      const [x,y]=q[0],w=q[2][0]-x,h=q[2][1]-y;
      const out=canvas(w,h);draw(out.getContext('2d'),src,x,y,w,h,0,0,out.width,out.height);return out;
    }
    const [a,b,c,d,e,f,g,h]=transform(q);
    const out=canvas(1284,810),ctx=out.getContext('2d'),dest=ctx.createImageData(out.width,out.height);
    const w=src.width,H=src.height,p=src.getContext('2d').getImageData(0,0,w,H).data;
    for(let y=0;y<out.height;y++){
      const v=(y+.5)/out.height;
      for(let x=0;x<out.width;x++){
        const u=(x+.5)/out.width,t=1+g*u+h*v;
        const X=clamp((a*u+b*v+c)/t-.5,0,w-1.001),Y=clamp((d*u+e*v+f)/t-.5,0,H-1.001);
        const l=Math.floor(X),r=Math.floor(Y),sx=X-l,sy=Y-r,i=4*(l+w*r),j=4*(x+y*out.width);
        for(let k=0;k<3;k++){
          const n=i+k,m=n+4*w;
          dest.data[j+k]=(p[n]*(1-sx)+p[n+4]*sx)*(1-sy)+(p[m]*(1-sx)+p[m+4]*sx)*sy;
        }
        dest.data[j+3]=255;
      }
    }
    ctx.putImageData(dest,0,0);return out;
  }
  const jpeg=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Could not prepare photo.')),'image/jpeg',.96));
  async function sheet(images,boxes,lib=PDFLib){
    const pdf=await lib.PDFDocument.create(),mm=72/25.4,page=pdf.addPage([210*mm,297*mm]);
    pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(lib.PrintScaling.None);
    const embeds=await Promise.all(images.map(async im=>pdf.embedJpg(await (await jpeg(im)).arrayBuffer())));
    for(const {x,y,w,h,source} of boxes){
      const box={x:x*mm,y:(297-y-h)*mm,width:w*mm,height:h*mm};
      page.drawImage(embeds[source],box);
      page.drawRectangle({...box,borderWidth:.25,borderColor:lib.rgb(.7,.7,.7)});
    }
    return new Blob([await pdf.save()],{type:'application/pdf'});
  }
  function editor(original,mode,title){
    return new Promise(resolve=>{
      const d=panel(title);d.classList.add('pt-modal');
      let src=original,q,drag,result=null;
      d.addEventListener('close',()=>resolve(result),{once:true});
      const tools=el('div',null,d,'pt-tools');
      const auto=btn('Auto crop',tools,()=>reset(true));
      const manual=btn('Manual',tools,()=>reset(false));
      btn('Rotate 90°',tools,()=>{
        const c=canvas(src.height,src.width),ctx=c.getContext('2d');
        ctx.translate(c.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(src,0,0);src=c;reset(true);
      });
      const area=el('div',null,d,'pt-area'),display=el('canvas',null,area);
      const handles=Array.from({length:mode==='passport'?0:4},(_,i)=>{
        const dot=btn('',area,()=>{},'pt-dot');
        dot.setAttribute('aria-label',['Top left','Top right','Bottom right','Bottom left'][i]);
        dot.onkeydown=e=>{
          if(!e.key.startsWith('Arrow'))return;
          e.preventDefault();
          move(i,q[i][0]+(Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'))*3,
            q[i][1]+(Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'))*3);
        };return dot;
      });
      el('p',mode==='passport'?'Drag the frame over the face. Leave space above the head.':mode==='card'?'Drag the four corners to the card edges. Keep the text upright.':'Drag the corners to crop or move the selection.',d,'pt-help');
      const zoom=el('input',null,d);zoom.type='range';zoom.min=1;zoom.max=4;zoom.step=.01;
      zoom.setAttribute('aria-label','Zoom');zoom.hidden=mode!=='passport';
      zoom.oninput=()=>{
        q=portrait(src.width,src.height,+zoom.value,(q[0][0]+q[2][0])/2,(q[0][1]+q[2][1])/2);paint(false);
      };
      function paint(isAuto){
        auto.setAttribute('aria-pressed',isAuto);manual.setAttribute('aria-pressed',!isAuto);
        const ctx=display.getContext('2d'),sx=display.width/src.width,sy=display.height/src.height;
        draw(ctx,src,0,0,display.width,display.height);
        ctx.beginPath();q.forEach(([x,y],i)=>ctx[i?'lineTo':'moveTo'](x*sx,y*sy));ctx.closePath();
        ctx.strokeStyle='#fff';ctx.lineWidth=Math.max(2,display.width/260);ctx.stroke();
        ctx.rect(0,0,display.width,display.height);ctx.fillStyle='rgba(5,18,10,.58)';ctx.fill('evenodd');
        handles.forEach((dot,i)=>{dot.style.left=q[i][0]*100/src.width+'%';dot.style.top=q[i][1]*100/src.height+'%'});
      }
      function reset(useAuto){
        zoom.value=1;drag=null;
        const k=Math.min(1,1000/Math.max(src.width,src.height));
        display.width=Math.round(src.width*k);display.height=Math.round(src.height*k);
        area.style.width='min(100%, '+(39*src.width/src.height)+'dvh)';
        q=useAuto?automatic(src,mode):mode==='passport'?portrait(src.width,src.height):rect(0,0,src.width,src.height);
        if(!valid(q))q=rect(0,0,src.width,src.height);
        paint(useAuto);
      }
      function move(i,x,y){
        x=clamp(x,0,src.width);y=clamp(y,0,src.height);
        const next=q.map(p=>p.slice());next[i]=[x,y];
        if(mode!=='card'){
          next[3-i][0]=x;next[i^1][1]=y;
          if(next[0][0]>=next[2][0]||next[0][1]>=next[2][1])return;
        }
        if(valid(next)){q=next;paint(false)}
      }
      const point=e=>{
        const r=display.getBoundingClientRect();return [(e.clientX-r.left)*src.width/r.width,(e.clientY-r.top)*src.height/r.height];
      };
      area.onpointerdown=e=>{
        if(drag)return;
        e.preventDefault();area.setPointerCapture(e.pointerId);
        drag={id:e.pointerId,i:handles.indexOf(e.target),start:point(e),before:q};
      };
      area.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        const [x,y]=point(e);
        if(drag.i>=0)return move(drag.i,x,y);
        const xs=drag.before.map(p=>p[0]),ys=drag.before.map(p=>p[1]);
        const dx=clamp(x-drag.start[0],-Math.min(...xs),src.width-Math.max(...xs));
        const dy=clamp(y-drag.start[1],-Math.min(...ys),src.height-Math.max(...ys));
        q=drag.before.map(([a,b])=>[a+dx,b+dy]);paint(false);
      };
      area.onlostpointercapture=area.onpointercancel=area.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null};
      const warning=el('small','',d,'pt-error');
      const actions=el('div',null,d,'pt-tools');
      if(mode==='photo')btn('Use full photo',actions,()=>{result=src;d.close()},'pill-ghost');
      btn('Apply crop',actions,()=>{
        try{result=crop(src,q,mode);d.close()}catch(e){warning.textContent=e.message}
      },'pri');
      reset(mode!=='photo');
    });
  }
  function preview(images,boxes){
    const c=canvas(840,1188),ctx=c.getContext('2d');c.className='prev pt-page';
    ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
    for(const {x,y,w,h,source} of boxes){
      const args=[x*4,y*4,w*4,h*4];
      if(images[source])ctx.drawImage(images[source],...args);
      else{ctx.fillStyle='#eef7ec';ctx.fillRect(...args);ctx.fillStyle='#24671b';ctx.font='bold 27px sans-serif';ctx.textAlign='center';ctx.fillText(translate(images.length===1?'Photo':source?'Back':'Front'),(x+w/2)*4,(y+h/2)*4)}
      ctx.strokeStyle='#b3b3b3';ctx.strokeRect(...args);
    }
    return c;
  }
  function builder(kind){
    if(items.length>=10)return toast('Up to 10 files per order.');
    const passport=kind==='passport',mode=passport?'passport':'card';
    const d=panel(passport?'Passport photos':translate(kind)+' · A4');d.classList.add('pt-modal');
    const images=Array(passport?1:2).fill(null),originals=images.slice();
    let count=8,busy=false;
    el('p',passport?'Choose how many copies of one photo to print on A4.':'Add both sides in landscape orientation. Check the corners before printing.',d,'pt-help');
    const slots=el('div',null,d,'pt-slots');
    const controls=images.map((_,i)=>{
      const label=passport?'Photo':i?'Back':'Front',slot=el('div',null,slots);
      const input=el('input',null,slot);input.type='file';input.accept='image/*';input.hidden=true;
      const pick=btn(label,slot,()=>input.click(),'pt-pick');
      const edit=btn('Adjust crop',slot,()=>adjust(originals[i]),'link-btn');edit.hidden=true;
      input.onchange=()=>{const file=input.files[0];input.value='';if(file)adjust(file)};
      async function adjust(file){
        if(busy)return;
        busy=true;notice.textContent=translate('Preparing photo…');refresh();
        try{
          const src=file===originals[i]?file:await read(file);
          if(!d.open)return;
          notice.textContent='';
          const out=await editor(src,mode,label);
          if(out&&d.open){originals[i]=src;images[i]=out;edit.hidden=false;pick.textContent='✓ '+translate(label)+' · '+translate('Replace')}
        }catch(e){notice.textContent=e.message}finally{busy=false;if(d.open)refresh()}
      }
      return [pick,edit];
    });
    if(passport){
      const row=el('label','Photos per sheet',d,'pt-row'),select=el('select',null,row);
      for(let i=1;i<=25;i++)select.add(new Option(String(i),String(i)));
      select.value=String(count);
      select.onchange=()=>{count=Number(select.value);refresh()};
    }
    const example=el('div',null,d,'pt-preview');
    const summary=el('strong',null,d,'pt-caption');
    el('small','Only the finished page uploads. Print at 100% for exact size.',d,'pt-help');
    const notice=el('div','',d,'pt-error');notice.setAttribute('role','status');
    const go=btn('Add A4 sheet',d,async()=>{
      if(busy||images.includes(null))return;
      busy=true;refresh();notice.textContent=translate('Preparing photo…');
      try{
        const boxes=passport?layout(count):cards();
        const blob=await sheet(images,boxes);
        if(!d.open)return;
        const c=preview(images,boxes);
        const name=passport?'Passport '+count+' photos.pdf':kind+' front and back.pdf';
        d.close();
        await handleFiles([{name,prepared:{blob,c,thumb:c.toDataURL('image/jpeg',.7)},layout:passport?'passport':'card'}]);
      }catch(e){notice.textContent=e.message;busy=false;if(d.open)refresh()}
    },'pri pt-add');
    function refresh(){
      for(const pair of controls)for(const b of pair)b.disabled=busy;
      const select=d.querySelector('select');if(select)select.disabled=busy;
      go.disabled=busy||images.includes(null);
      example.replaceChildren(preview(images,passport?layout(count):cards()));
      summary.textContent=passport?count+' '+translate('Photos')+' · 35 × 45 mm · ₹'+(S.services?.passportPrice??50):'2 × 85.6 × 54 mm · A4';
    }
    refresh();
  }
  async function photo(file){
    const src=await read(file);
    if(ctrl?.signal.aborted)return null;
    $('load').hidden=true;
    const c=await editor(src,'photo',file.name);
    $('load').hidden=false;
    if(!c)return null;
    c.className='prev';
    const k=Math.min(1,300/Math.max(c.width,c.height));
    const blob=await jpeg(c),mini=canvas(c.width*k,c.height*k);
    draw(mini.getContext('2d'),c,0,0,mini.width,mini.height);
    return {blob,c,thumb:mini.toDataURL('image/jpeg',.65)};
  }
  return {builder,photo,layout,cards,detect,portrait,transform,sheet,valid,crop};
})();
if(typeof module!=='undefined')module.exports=PhotoTools;
