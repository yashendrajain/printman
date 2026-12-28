const {JSDOM}=require('jsdom');
const fs=require('fs'),assert=require('assert/strict');
const read=n=>fs.readFileSync('public/'+n,'utf8');
const shop={shop:'Print Man',name:'Print Man',address:'Block 12',city:'Ahmedabad',pincode:'380001',slug:'test',bwS:3,bwD:5,coS:10,coD:18,staple:5,spiral:40,upi:'shop@upi',razorpay:true};
async function test(n,script){
 const doc=new JSDOM(read(n+'.html'),{pretendToBeVisual:true,url:'https://test.local/',runScripts:'outside-only'});
 const w=doc.window;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.remove();this.dispatchEvent(new w.Event('close'))};
 w.Response=Response;w.AbortController=AbortController;w.AbortSignal=AbortSignal;w.scrollTo=()=>{};w.matchMedia=()=>({matches:true});
 w.fetch=async u=>Response.json(u.endsWith('/settings')?shop:u.endsWith('/me')?{shop}:{shop,stats:{},orders:[],expenses:[],customers:[],role:'owner'});
 const code=read('ui.js')+'\n'+(n==='index'?read('customer.js')+'\n'+read('photo.js'):read('counter.js'))+'\n'+read(n+'.js');
 await w.eval(code+'\n;(async()=>{await new Promise(r=>setTimeout(r,20));'+script+'})()');
 doc.window.close();
}
(async()=>{
await test('index',`
const tick=()=>new Promise(r=>setTimeout(r,20));
HTMLCanvasElement.prototype.getContext=function(){return new Proxy({canvas:this,getImageData:()=>({data:new Uint8ClampedArray(this.width*this.height*4)}),createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)})},{get:(o,k)=>o[k]||(()=>{})})};
HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,';
HTMLCanvasElement.prototype.toBlob=cb=>cb({arrayBuffer:async()=>new ArrayBuffer(10)});
window.PDFLib={PDFDocument:{create:async()=>({addPage:()=>({drawImage(){},drawRectangle(){}}),catalog:{getOrCreateViewerPreferences:()=>({setPrintScaling(){}})},embedJpg:async()=>({}),save:async()=>new Uint8Array(8)})},PrintScaling:{None:'None'},rgb:()=>0};
window.createImageBitmap=async()=>({width:220,height:150,close(){}});
let uploads=0;
window.fetch=async(u,o)=>{
 if(u==='/api/upload-url')return Response.json({id:'demo',url:'/storage'});
 if(u==='/storage'&&o.body.type==='application/pdf'){uploads++;return Response.json({})}
 if(u==='/api/verify')return Response.json({token:'verified',pages:1,expiresAt:Date.now()+900000});
 throw Error('Unexpected request');
};
async function pick(i){
 const input=document.querySelectorAll('.pt-slots input')[i];
 Object.defineProperty(input,'files',{value:[{type:'image/jpeg',size:1024}]});
 input.onchange();await tick();
 const crop=[...document.querySelectorAll('.pt-modal')].at(-1);
 if(!crop.querySelector('.pt-area'))throw Error('No editor');
 crop.querySelectorAll('.pt-tools button')[1].click();
 crop.querySelectorAll('.pt-tools button')[0].click();
 crop.querySelector('.pt-tools .pri').click();await tick();
}
document.querySelector('.pt-id button').click();await pick(0);
if(!document.querySelector('.pt-add').disabled||uploads)throw Error('ID front uploaded alone');
await pick(1);await document.querySelector('.pt-add').onclick();
if(uploads!==1||items[0].layout!=='card'||items[0].pages!==1)throw Error('ID upload '+uploads+' '+items.length+' '+msg+' '+document.querySelector('.pt-error')?.textContent);
PhotoTools.builder('passport');const count=document.querySelector('.pt-row select');
count.value='12';count.onchange();await pick(0);
await document.querySelector('.pt-add').onclick();
if(uploads!==2||items.length!==2||items[1].name!=='Passport 12 photos.pdf'||total()!==53)throw Error('Incorrect sheet billing');
console.log('ID and passport flows OK');
`)

await test('index',`
const choose=document.querySelector('select');choose.value='gu';choose.onchange();
if(!document.body.textContent.includes('ફાઇલ અપલોડ કરો')||!document.querySelector('.pm-address').href.includes('Block'))throw Error('Language or address');
items=[{c:document.createElement('canvas'),name:'file.jpg',pages:1,copies:1,bind:'none',expiresAt:Date.now()+60000}];view='edit';draw();
document.querySelector('.bar-cta').click();
document.querySelector('.link-remove').click();document.querySelector('.pm-toast button').click();
if(!document.querySelector('.bar-place'))throw Error('Undo');
const before=document.querySelector('.bar-place');
document.querySelectorAll('.pm-methods button')[1].click();
if(payMethod!=='razorpay'||before!==document.querySelector('.bar-place'))throw Error('Payment selection redraw');
who={name:'Test',phone:'1234567890'};
window.fetch=async u=>Response.json(u==='/api/orders'?{key:'11111111-1111-4111-8111-111111111111'}:{payment_method:'razorpay',no:12,shop:'Test',total:3,paid:false,status:'New'});
await document.querySelector('.bar-place').onclick();
if($('app').inert||!$('app').textContent.includes('with Razorpay'))throw Error('Checkout inactive');
const ref=document.querySelector('#utr'),form=ref.form;
ref.value='123456789012';
window.fetch=async()=>Response.json({state:'pending'});
await form.onsubmit({preventDefault(){}});
if(form.querySelector('button').disabled||!document.body.textContent.includes('processing'))throw Error('Stuck UTR');
window.fetch=async()=>{throw Error('Network unavailable')};
await form.onsubmit({preventDefault(){}});
if(form.querySelector('button').disabled||!document.body.textContent.includes('Network unavailable'))throw Error('Stuck network');
window.fetch=async()=>Response.json({payment_method:'razorpay',no:12,shop:'Test',total:3,paid:true,status:'New'});
await track();
if(!$('app').textContent.includes('ચુકવણી સફળ થઈ!'))throw Error('Payment confirmation');
window.fetch=async()=>Response.json({payment_method:'upi',upi:'demo@upi',upiQr:'data:image/png;base64,AA==',total:3,no:12,paid:false,status:'New'});
await track();if(!document.querySelector('#utr'))throw Error('Direct UPI');
const direct=document.querySelector('#utr');direct.value='123456789012';
window.fetch=async u=>Response.json(u.endsWith('/utr')?{state:'manual'}:{payment_method:'upi',upi:'demo@upi',utr:direct.value,total:3,no:12,paid:false,status:'New'});
await direct.form.onsubmit({preventDefault(){}});
if(!document.querySelector('.pm-pay')?.textContent.includes(direct.value)||document.querySelector('.pm-scan,.pm-receipt'))throw Error('UTR review');
window.fetch=async()=>Response.json({payment_method:'cash',paid:true,no:12,total:3,status:'Ready',receipt:{no:12,method:'cash',seller:shopStub(),lines:[{label:'Print',quantity:1,amount:3,rate:3}],total:3,date:new Date()}});
function shopStub(){return {name:'Sample shop',address:'Road 7'}}
await track();if(!document.querySelector('.pm-receipt')?.textContent.includes('Road 7'))throw Error('Receipt');
history.replaceState({},'','/');
items=[{c:document.createElement('canvas'),name:'test.jpg',pages:1,copies:1,bind:'none',expiresAt:Date.now()+60000}];
view='pay';payMethod='counter';draw();
let calls=0;
window.fetch=async u=>{calls++;return Response.json(u==='/api/orders'?{no:17,key:'11111111-1111-4111-8111-111111111117'}:{no:17,total:3,payment_method:'counter',status:'New',paid:false})};
const place=document.querySelector('.bar-place');
let strokes=0;
window.matchMedia=()=>({matches:false});
window.SVGElement.prototype.animate=function(){strokes++};
window.HTMLElement.prototype.animate=function(){};
const submitted=Promise.all([place.onclick(),place.onclick()]);
await new Promise(resolve=>setTimeout(resolve,50));
if(strokes!==2||!document.querySelector('.pm-placed')||document.querySelector('.track-steps'))throw Error('Counter motion order');
await submitted;
if(calls!==2||!document.querySelector('.track-steps')||document.querySelector('.pm-placed,.pm-receipt'))throw Error('Counter status');
console.log('customer checkout OK');`);
await test('admin',`
if(document.querySelector('textarea').value!=='Block 12')throw Error('Address');
stage='dashboard';tab='Settings';await loadDashboard();
if(document.querySelector('textarea').value!=='Block 12')throw Error('Settings');
if(!document.body.textContent.includes('Pair computer'))throw Error('Missing pairing panel');
window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}));
if(document.querySelector('.pm-key,dialog[open]'))throw Error('Shortcut still present');
const address=document.querySelector('textarea');address.value='Shop 8, Market';address.oninput();
const realFetch=window.fetch;
let updates=0;
window.fetch=async(u,opts)=>{updates++;if(Object.keys(JSON.parse(opts.body)).join()!=='address')throw Error('Wrong fields');return Response.json({shop:{address:address.value}})};
await document.querySelector('.pm-save').onclick();
if(updates!==1||!address.isConnected||address.dataset.dirty||D.shop.address!==address.value)throw Error('Settings save failed');
const sw=document.querySelector('[role=switch]');
window.fetch=async()=>{throw Error('Offline')};await sw.onclick();
if(sw.getAttribute('aria-checked')!=='true'||sw.disabled)throw Error('Switch rollback');
window.fetch=realFetch;
for(tab of ['Dashboard','Orders','Customers','QR'])render();
quickSale();if(!document.querySelector('.pm-line'))throw Error('Sale form');document.querySelector('dialog').close();
collect({no:55,total:6,name:'Test'});if(document.querySelector('dialog select').value!=='cash')throw Error('Cash');document.querySelector('dialog').close();
tab='Orders';D.orders=[{no:42,name:'Test',status:'Delivered',paid:true,payment_method:'cash',total:20,items:[{name:'abc',copies:1,pages:2,uploadedAt:Date.now()}],at:new Date()}];render();
if([...document.querySelectorAll('.ord-card button')].map(b=>b.textContent).join(',')!=='Receipt')throw Error('Unexpected completed actions');
const first=document.querySelector('.ord-card');
D.orders.unshift({no:43,name:'Test',status:'New',review:true,utr:'123456789012',paid:false,payment_method:'upi',total:20,items:[],at:new Date()});
refreshRows();
if(!first.isConnected||!document.querySelector('.pm-reference'))throw Error('Keyed update');
collect(D.orders[0]);if(document.querySelector('dialog input[type=checkbox]').checked)throw Error('Premature completion');
document.querySelector('dialog').close();
window.fetch=async()=>{throw Error('No connection')};await optimistic(D.orders[0],'Printing');
if(D.orders[0].status!=='New'||!first.isConnected||document.querySelector('.ord-card[aria-busy]'))throw Error('Order rollback');
if(document.body.textContent.includes('Token board'))throw Error('Board still present');
D.device={enabled:true};D.orders[0].review=false;D.orders[0].utr=null;
collect(D.orders[0]);const box=document.querySelector('dialog input[type=checkbox]');
if(!box.disabled||box.checked)throw Error('Cash deletes before printing');
document.querySelector('dialog').close();
D.orders[0].auto_state='queued';D.orders[0].paid=true;refreshRows();
if(!document.body.textContent.includes('Switch to manual')||document.querySelector('[data-order="43"]').textContent.includes('Complete'))throw Error('Wrong queue controls');
const now=Date.now();
const trial={kind:'trial',id:'demo',firstOpen:new Date(now).toISOString(),serverTime:now,until:new Date(now+600000).toISOString()};
setMembership(trial,true);
if(document.querySelectorAll('.pm-offer').length!==3||!document.querySelector('.pm-offer.best').textContent.includes('6,000'))throw Error('Plans');
document.querySelector('.pm-plans').close();
setMembership({...trial,id:'demo2',serverTime:now+300001},true);
await new Promise(r=>setTimeout(r,25));
if(!document.querySelector('.pm-plans')?.textContent.includes('trial version'))throw Error('Trial reminder');
setMembership({kind:'paid'});
console.log('admin OK');`)
})().catch(e=>{console.error(e);process.exit(1)})
