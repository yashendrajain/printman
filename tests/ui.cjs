const {JSDOM}=require('jsdom');
const fs=require('fs'),assert=require('assert/strict');
const read=n=>fs.readFileSync('public/'+n,'utf8');
const shop={shop:'Print Man',name:'Print Man',address:'Block 12',city:'Ahmedabad',pincode:'380001',slug:'test',bwS:3,bwD:5,coS:10,coD:18,staple:5,spiral:40,upi:'shop@upi',razorpay:true};
async function test(n,script){
 const doc=new JSDOM(read(n+'.html'),{pretendToBeVisual:true,url:'https://test.local/',runScripts:'outside-only'});
 const w=doc.window;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.remove()};
 w.Response=Response;w.AbortSignal=AbortSignal;w.scrollTo=()=>{};w.matchMedia=()=>({matches:true});
 w.fetch=async u=>Response.json(u.endsWith('/settings')?shop:u.endsWith('/me')?{shop}:{shop,stats:{},orders:[],expenses:[],customers:[],role:'owner'});
 const code=read('ui.js')+'\n'+(n==='index'?read('customer.js'):read('counter.js'))+'\n'+read(n+'.js');
 await w.eval(code+'\n;(async()=>{await new Promise(r=>setTimeout(r,20));'+script+'})()');
 doc.window.close();
}
(async()=>{
await test('index',`
const choose=document.querySelector('select');choose.value='gu';choose.onchange();
if(!document.body.textContent.includes('ફાઇલ અપલોડ કરો')||!document.querySelector('.pm-address').href.includes('Block'))throw Error('Language or address');
items=[{c:document.createElement('canvas'),name:'file.jpg',pages:1,copies:1,bind:'none',expiresAt:Date.now()+60000}];view='edit';draw();
document.querySelector('.bar-cta').click();
document.querySelector('.link-remove').click();document.querySelector('.pm-toast button').click();
if(!document.querySelector('.bar-place'))throw Error('Undo');
payMethod='razorpay';who={name:'Test',phone:'1234567890'};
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
window.fetch=async()=>Response.json({payment_method:'cash',paid:true,no:12,total:3,status:'Ready',receipt:{no:12,method:'cash',seller:shopStub(),lines:[{label:'Print',quantity:1,amount:3,rate:3}],total:3,date:new Date()}});
function shopStub(){return {name:'Sample shop',address:'Road 7'}}
await track();if(!document.querySelector('.pm-receipt')?.textContent.includes('Road 7'))throw Error('Receipt');
console.log('customer checkout OK');`);
await test('admin',`
if(document.querySelector('textarea').value!=='Block 12')throw Error('Address');
stage='dashboard';tab='Settings';await loadDashboard();
if(document.querySelector('textarea').value!=='Block 12')throw Error('Settings');
for(tab of ['Dashboard','Orders','Customers','QR'])render();
quickSale();if(!document.querySelector('.pm-line'))throw Error('Sale form');document.querySelector('dialog').close();
collect({no:55,total:6,name:'Test'});if(document.querySelector('dialog select').value!=='cash')throw Error('Cash');document.querySelector('dialog').close();
tab='Orders';D.orders=[{no:42,name:'Test',status:'Delivered',paid:true,payment_method:'cash',total:20,items:[{name:'abc',copies:1,pages:2,uploadedAt:Date.now()}],at:new Date()}];render();
if([...document.querySelectorAll('.ord-card button')].map(b=>b.textContent).join(',')!=='Receipt')throw Error('Unexpected completed actions');
if(document.body.textContent.includes('Token board'))throw Error('Board still present');
console.log('admin OK');`)
})().catch(e=>{console.error(e);process.exit(1)})
