const {createHmac,timingSafeEqual}=require('node:crypto');
const {bounded}=require('./runtime');
const {RAZORPAY_KEY_ID:key,RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:hook,RAZORPAY_SHOP_ID:sid}=process.env;
const enabled=id=>!!(key&&secret&&hook&&sid&&sid===id);
function signed(raw,signature,k){
  if(!k||!raw||!/^\w{64}$/.test(signature||''))return false;
  const digest=createHmac('sha256',k).update(raw).digest('hex');
  return timingSafeEqual(Buffer.from(digest),Buffer.from(String(signature)));
}
async function call(path,body){
  const r=await bounded('https://api.razorpay.com/v1/'+path,{
    method:body?'POST':'GET',headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},
    body:body&&JSON.stringify(body)
  });
  if(!r.ok)throw Error('Gateway unavailable');
  return r.json();
}
function routes(app,{sb,h,bad,ok,findOrderByKey}){
  async function confirm(o,p){
    if(!o||!enabled(o.shop_id)||o.payment_method!=='razorpay'||!o.gateway_id||
      p.order_id!==o.gateway_id||!/^pay_[a-zA-Z0-9]+$/.test(p.id)||p.currency!=='INR'||
      p.amount!==Math.round(o.total*100)||p.status!=='captured'||p.captured!==true)
      throw bad('Payment not confirmed. Check the order again shortly.',409);
    if(o.paid&&o.payment_id===p.id)return;
    const row=ok(await sb.from('orders').update({paid:true,paid_at:new Date().toISOString(),payment_id:p.id})
      .eq('gateway_id',o.gateway_id).eq('paid',false).neq('status','Cancelled').select('no').maybeSingle());
    if(!row)throw bad('Check payment status with the shop.',409);
  }
  app.post('/api/track/:k/checkout',h(async(q,r)=>{
    let o=await findOrderByKey(q.params.k);
    if(!enabled(o.shop_id)||o.payment_method!=='razorpay'||o.paid||o.status==='Cancelled'||
      o.items.some(i=>!i.uploadedAt||Date.now()>=i.uploadedAt+900000))throw bad('Checkout unavailable or files expired.',409);
    const amount=Math.round(o.total*100);
    if(!o.gateway_id){
      const order=await call('orders',{amount,currency:'INR',receipt:'print_'+o.no});
      if(!/^order_[a-zA-Z0-9]+$/.test(order.id)||order.amount!==amount||order.currency!=='INR')throw bad('Invalid gateway order.',502);
      ok(await sb.from('orders').update({gateway_id:order.id}).eq('no',o.no).is('gateway_id',null).neq('status','Cancelled'));
      o=await findOrderByKey(q.params.k);
    }
    if(!o.gateway_id||o.paid||o.status==='Cancelled')throw bad('Check order status.',409);
    r.json({key,order_id:o.gateway_id,amount,currency:'INR'});
  }));
  app.post('/api/track/:k/confirm',h(async(q,r)=>{
    const o=await findOrderByKey(q.params.k);
    const {razorpay_payment_id:id,razorpay_signature:sig,razorpay_order_id:oid}=q.body;
    if(!o.gateway_id||oid!==o.gateway_id||!/^pay_[a-zA-Z0-9]+$/.test(id)||!signed(oid+'|'+id,sig,secret))throw bad('Invalid signature.',401);
    const payment=await call('payments/'+id);
    if(payment.id!==id)throw bad('Payment mismatch.',409);
    await confirm(o,payment);r.json({ok:true});
  }));
  app.post('/api/webhooks/razorpay',h(async(q,r)=>{
    if(!signed(q.rawBody,q.get('x-razorpay-signature'),hook))throw bad('Invalid webhook.',401);
    if(q.body.event==='payment.captured'){
      const p=q.body.payload?.payment?.entity;
      if(!p?.order_id)throw bad('Missing order.');
      await confirm(ok(await sb.from('orders').select('*').eq('gateway_id',p.order_id).maybeSingle()),p);
    }
    r.json({ok:true});
  }));
}
module.exports={enabled,routes};
