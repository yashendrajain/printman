const test=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http'),{Duplex}=require('node:stream'),crypto=require('node:crypto');
const sid=crypto.randomUUID(),key=crypto.randomUUID(),secret=crypto.randomBytes(32).toString('hex');
Object.assign(process.env,{VERCEL_ENV:'preview',PRINTMAN_LIVE:'false',SUPABASE_URL:'https://mock.invalid',SUPABASE_SERVICE_KEY:'local-test',SESSION_SECRET:secret,CRON_SECRET:secret,
  CASHFREE_MODE:'sandbox',CASHFREE_APP_ID:'test',CASHFREE_SECRET_KEY:secret,CASHFREE_SHOP_ID:sid,RAZORPAY_KEY_ID:'test',RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:secret,RAZORPAY_SHOP_ID:sid,UPSTASH_REDIS_REST_URL:''});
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
let order,removed,role='staff',attempts=[],cfStatus='ACTIVE';
global.fetch=async(input,options)=>{
  const url=new URL(input),path=url.pathname,method=options.method;
  const payload=options.body?JSON.parse(options.body):null;
  const result=data=>Response.json(data);
  if(path.endsWith('/shop_users'))return result([{role,password_hash:'test-hash',email:'staff@example.org',shops:shop}]);
  if(path.endsWith('/pm_orders')){
    assert.equal(payload.sid,sid);assert.equal(payload.period,'review');assert.equal(payload.skip_rows,0);
    return result({orders:[{no:order.no,review:true,utr:order.submitted_utr}],reviews:1});
  }
  if(path.endsWith('/pm_ahead'))return result(0);
  if(path.endsWith('/shops'))return result([shop]);
  if(path.endsWith('/pm_expired'))return result([{name:'expired'}]);
  if(path.endsWith('/object/prints')){removed=payload.prefixes;return result([])}
  if(url.hostname==='sandbox.cashfree.com'){
    assert.equal(options.headers['x-client-secret'],secret);
    if(path.endsWith('/payments'))return result(attempts);
    if(method==='GET')return result({order_id:order.gateway_id,order_currency:'INR',order_amount:3,order_status:cfStatus});
    return result({...payload,order_status:'ACTIVE',payment_session_id:'session_mock'});
  }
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
  assert.equal(order.total,54);assert.equal(order.direct_cost,undefined);
  assert.equal((await request('saas/receipt/1',null,headers)).status,409);
  assert.equal((await request('saas/order/1',{status:'Delivered'},headers)).status,409);
  assert.equal((await request('saas/order/1',{paid:true,method:'cash'},headers)).status,200);
  assert.equal((await request('saas/order/1',{paid:true,method:'cash'},headers)).status,409);
  assert.equal(order.status,'Delivered');
  const r=await request('saas/receipt/1',null,headers);
  assert.equal(r.status,200);
  assert.equal(r.body.receipt.total,54);assert.equal(r.body.receipt.method,'cash');
  assert.equal(r.body.receipt.lines.length,2);assert.equal(r.body.receipt.lines[0].cost,undefined);
  assert.equal(r.body.receipt.seller.owner_name,undefined);assert.ok(r.body.qr.startsWith('data:image/png'));
  order.payment_method='upi';order.paid=false;
  assert.equal((await request('track/'+key+'/utr',{utr:'123456789012'})).status,200);
  assert.equal(order.paid,false);
  const inbox=await request('saas/dashboard?kind=orders&only=orders&period=review',null,headers);
  assert.equal(inbox.body.reviews,1);assert.equal(inbox.body.orders[0].utr,'123456789012');
  assert.equal((await request('track/'+key)).body.receipt,null);
  assert.equal((await request('track/'+key+'/utr',{utr:'123456789012'})).body.state,'manual');
  assert.equal((await request('saas/order/1',{paid:true,method:'upi',utr:'111122223333'},headers)).status,409);
  assert.equal((await request('saas/order/1',{paid:true,method:'cash'},headers)).status,409);
  assert.equal(order.paid,false);
  assert.equal((await request('saas/order/1',{paid:true,method:'upi',utr:'123456789012'},headers)).status,200);
  assert.equal(order.submitted_utr,null);assert.equal(order.paid,true);
});
test('receipt redaction',()=>{
  const {receipt}=require('../lib/sales');
  const items=[{pages:3,copies:2,color:false,duplex:true,bind:'spiral',name:'confidential.pdf',amount:40}];
  assert.ok(!JSON.stringify(receipt({paid:true,items},shop)).includes('confidential.pdf'));
});
test('Cashfree requires a signed event and matching provider capture',async()=>{
  const headers={'idempotency-key':crypto.randomUUID()};
  order=null;attempts=[];
  const file={shopId:sid,id:crypto.randomUUID(),pages:1,type:'application/pdf',uploadedAt:Date.now()};
  const body={name:'Test',shop:'test',phone:'9999999999',total:3,paymentMethod:'cashfree',items:[{copies:1,token:sign(file)}]};
  assert.equal((await request('orders',body,headers)).status,200);
  const checkout=await request('track/'+key+'/checkout',{});
  assert.equal(checkout.body.paymentSessionId,'session_mock');assert.equal(checkout.body.mode,'sandbox');
  const submit=utr=>request('track/'+key+'/utr',{utr});
  assert.equal((await submit('123')).status,400);
  const p={cf_payment_id:'456789',order_id:order.gateway_id,order_amount:3,payment_amount:3,payment_currency:'INR',
    payment_status:'SUCCESS',is_captured:false,payment_group:'upi',bank_reference:'123456789012'};
  attempts=[p];
  assert.equal((await submit(p.bank_reference)).body.state,'pending');assert.equal(order.paid,false);
  assert.equal(order.submitted_utr,p.bank_reference);
  assert.equal((await request('track/'+key)).body.utr,p.bank_reference);
  p.is_captured=true;
  assert.equal((await submit('999999999999')).body.state,'mismatch');assert.equal(order.paid,false);
  const event={type:'PAYMENT_SUCCESS_WEBHOOK',data:{order:{order_id:p.order_id},payment:{cf_payment_id:p.cf_payment_id}}};
  const stamp=String(Date.now());
  const sig=crypto.createHmac('sha256',secret).update(stamp+JSON.stringify(event)).digest('base64');
  const send=(value=sig)=>request('webhooks/cashfree',event,{'x-webhook-timestamp':stamp,'x-webhook-signature':value});
  assert.equal((await send('invalid')).status,401);
  p.payment_amount=2;assert.equal((await send()).status,409);assert.equal(order.paid,false);
  p.payment_amount=3;p.order_id='unrelated';
  assert.equal((await send()).status,503);assert.equal(order.paid,false);
  p.order_id=order.gateway_id;
  assert.equal((await send()).status,503);assert.equal(order.paid,false);
  cfStatus='PAID';
  assert.equal((await send()).status,200);assert.equal(order.paid,true);
  assert.equal((await send()).status,200);assert.equal(order.payment_id,'cf_456789');
  order.paid=false;order.payment_id=null;
  assert.equal((await submit(p.bank_reference)).body.state,'paid');
  assert.equal(order.submitted_utr,null);assert.equal(order.utr,p.bank_reference);
});
