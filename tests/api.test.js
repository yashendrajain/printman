const test=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http'),{Duplex}=require('node:stream'),crypto=require('node:crypto');
const sid=crypto.randomUUID(),key=crypto.randomUUID(),secret=crypto.randomBytes(32).toString('hex');
Object.assign(process.env,{SUPABASE_URL:'https://mock.invalid',SUPABASE_SERVICE_KEY:'local-test',SESSION_SECRET:secret,CRON_SECRET:secret,
  RAZORPAY_KEY_ID:'test',RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:secret,RAZORPAY_SHOP_ID:sid,UPSTASH_REDIS_REST_URL:''});
const app=require('../api');
function request(path,body,headers={}){
  return new Promise((resolve,reject)=>{
    const data=body?Buffer.from(JSON.stringify(body)):Buffer.alloc(0);
    let text='';
    const sock=new Duplex({read(){},write(chunk,enc,cb){text+=chunk.toString();cb()}});
    sock.remoteAddress="127.0.0.1";
    const q=new http.IncomingMessage(sock);
    q.method=body?'POST':'GET';q.url='/api/'+path;q.headers={host:'localhost','content-type':'application/json','content-length':String(data.length),'accept-encoding':'identity',...headers};
    const r=new http.ServerResponse(q);r.assignSocket(sock);r.end=function(b){text="\r\n\r\n"+b;this.emit("finish");return this};
    r.on('finish',()=>{try{resolve({status:r.statusCode,headers:r.getHeaders(),body:JSON.parse(text.split('\r\n\r\n')[1])})}catch(e){reject(e)}});
    q.push(data);q.push(null);app(q,r);
  });
}
const shop={id:sid,slug:'test',owner_age:49,owner_name:'private',budget:20,active:true,bw_s:3,upi:'test@upi'};
let order,removed,role='staff',attempts=[];
global.fetch=async(input,options)=>{
  const url=new URL(input),path=url.pathname,method=options.method;
  const payload=options.body?JSON.parse(options.body):null;
  const result=data=>Response.json(data);
  if(path.endsWith('/shop_users'))return result([{role,password_hash:'test-hash',email:'staff@example.org',shops:shop}]);
  if(path.endsWith('/pm_ahead'))return result(0);
  if(path.endsWith('/shops'))return result([shop]);
  if(path.endsWith('/pm_expired'))return result([{name:'expired'}]);
  if(path.endsWith('/object/prints')){removed=payload.prefixes;return result([])}
  if(path.endsWith('/payments'))return result({items:attempts});
  if(path.endsWith('/payments/pay_abc'))return result(attempts[0]);
  if(url.hostname==='api.razorpay.com')return result({id:'order_demo',currency:'INR',amount:300});
  if(path.endsWith('/orders')){
    if(method==='POST'){order={paid:false,status:'New',...payload,key,no:1};return result({key,no:1,paid:order.paid})}
    if(method==='PATCH')Object.assign(order,payload);
    return result(order?[order]:[]);
  }
  throw Error('Unexpected upstream request');
};
function sign(payload){
  const b=Buffer.from(JSON.stringify(payload)).toString('base64url');
  return b+'.'+crypto.createHmac('sha256',secret).update(b).digest('base64url');
}
test('private settings and protected routes',async()=>{
  const res=await request('settings');
  assert.equal(res.status,200);assert.equal(res.body.owner_age,undefined);assert.equal(res.body.budget,undefined);
  assert.equal((await request('saas/dashboard')).status,401);
  const cookie='__Host-pm='+sign({sid,version:crypto.createHmac('sha256',secret).update('test-hash').digest('base64url'),uid:crypto.randomUUID(),exp:Date.now()+20000});
  assert.equal((await request('saas/me',null,{cookie})).status,200);
  assert.equal((await request('saas/settings',{address:'street'},{cookie})).status,403);
  assert.equal((await request('auth/login',{email:'demo@printman.in',password:'x'})).status,401);
});
test('only scheduled cleanup removes expired objects',async()=>{
  assert.equal((await request('cleanup')).status,401);
  const res=await request('cleanup',null,{authorization:'Bearer '+secret});
  assert.equal(res.status,200);assert.deepEqual(removed,['expired']);
});
test('order price, expiry, idempotency and gateway confirmation',async()=>{
  const headers={'idempotency-key':crypto.randomUUID()};
  const file={shopId:sid,id:crypto.randomUUID(),pages:1,type:'application/pdf',uploadedAt:Date.now()};
  const body={name:'Test',shop:'test',phone:'9999999999',total:3,paymentMethod:'razorpay',items:[{copies:1,token:sign(file)}]};
  assert.equal((await request('orders',{...body,total:1},headers)).status,409);
  assert.equal((await request('orders',{...body,items:[{copies:1,token:sign({...file,uploadedAt:Date.now()-901000})}]},headers)).status,410);
  assert.deepEqual((await request('orders',body,headers)).body,{key,no:1});
  assert.deepEqual((await request('orders',body,headers)).body,{key,no:1});
  assert.equal((await request('orders',{...body,name:'Changed'},headers)).status,409);
  assert.equal((await request('track/'+key+'/checkout',{})).body.order_id,'order_demo');
  assert.equal((await request('track/'+key+'/confirm',{})).status,401);
  const p={id:'pay_abc',order_id:'order_demo',currency:'INR',amount:100,status:'captured',captured:true};
  attempts=[{...p,amount:300,status:'failed',captured:false}];
  const recheck=()=>request('track/'+key+'/reconcile',{});
  assert.equal((await recheck()).body.state,'failed');assert.equal(order.paid,false);
  attempts[0].status='authorized';
  assert.equal((await recheck()).body.state,'pending');assert.equal(order.paid,false);
  attempts=[p];
  assert.equal((await recheck()).status,409);assert.equal(order.paid,false);
  const event={event:'payment.captured',payload:{payment:{entity:p}}};
  const send=()=>request('webhooks/razorpay',event,{'x-razorpay-signature':crypto.createHmac('sha256',secret).update(JSON.stringify(event)).digest('hex')});
  assert.equal((await send()).status,409);assert.equal(order.paid,false);
  p.amount=300;assert.equal((await send()).status,200);assert.equal(order.paid,true);
  assert.equal((await send()).status,200);
  order.paid=false;order.payment_id=null;
  assert.equal((await recheck()).body.state,'paid');assert.equal(order.paid,true);
  order.paid=false;order.payment_id=null;
  const callback={razorpay_order_id:p.order_id,razorpay_payment_id:p.id,
    razorpay_signature:crypto.createHmac('sha256',secret).update(p.order_id+'|'+p.id).digest('hex')};
  assert.equal((await request('track/'+key+'/confirm',callback)).status,200);
  assert.equal(order.paid,true);
  assert.equal((await request('track/'+key)).body.receipt.reference,p.id);
  assert.equal((await request('webhooks/razorpay',event,{'x-razorpay-signature':'bad'})).status,401);
});
test('walk-in billing, bank review, cash confirmation and receipt privacy',async()=>{
  const cookie='__Host-pm='+sign({sid,version:crypto.createHmac('sha256',secret).update('test-hash').digest('base64url'),uid:crypto.randomUUID(),exp:Date.now()+20000});
  const headers={cookie};
  const sale={requestId:crypto.randomUUID(),method:'counter',lines:[
    {name:'Xerox',rate:2,cost:.7,quantity:20,pages:1},
    {name:'Binding',rate:14,cost:5,quantity:1,pages:0}]};
  assert.equal((await request('saas/sale',sale,headers)).status,403);
  role='owner';
  assert.equal((await request('saas/order/1',{paid:true,method:'cash'},headers)).status,403);
  assert.equal((await request('saas/sale',{...sale,method:'upi'},headers)).status,400);
  assert.equal((await request('saas/sale',sale,headers)).status,200);
  assert.equal(order.total,54);assert.equal(order.direct_cost,19);
  assert.equal((await request('saas/receipt/1',null,headers)).status,409);
  assert.equal((await request('saas/order/1',{paid:true,method:'cash'},headers)).status,200);
  assert.equal((await request('saas/order/1',{paid:true,method:'cash'},headers)).status,409);
  const r=await request('saas/receipt/1',null,headers);
  assert.equal(r.status,200);
  assert.equal(r.body.receipt.total,54);assert.equal(r.body.receipt.method,'cash');
  assert.equal(r.body.receipt.lines.length,2);assert.equal(r.body.receipt.lines[0].cost,undefined);
  assert.equal(r.body.receipt.seller.owner_name,undefined);assert.ok(r.body.qr.startsWith('data:image/png'));
  order.payment_method='upi';order.paid=false;
  assert.equal((await request('track/'+key+'/utr',{utr:'123456789012'})).status,200);
  assert.equal(order.paid,false);
  assert.equal((await request('track/'+key)).body.receipt,null);
});
test('duplex cost, binding and redaction',()=>{
  const {printCost,receipt}=require('../lib/sales');
  const items=[{pages:3,copies:2,color:false,duplex:true,bind:'spiral',name:'confidential.pdf',amount:40}];
  assert.equal(printCost(items,{paper:1,black:.5,spiral:3}),13);
  assert.equal(printCost(items,{}),null);
  assert.ok(!JSON.stringify(receipt({paid:true,items},shop)).includes('confidential.pdf'));
});
