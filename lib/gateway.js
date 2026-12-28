const {createHmac,timingSafeEqual,createHash}=require('node:crypto');
const {bounded}=require('./runtime');
const {RAZORPAY_KEY_ID:key,RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:hook,RAZORPAY_SHOP_ID:sid,
  CASHFREE_APP_ID:appId,CASHFREE_SECRET_KEY:cfSecret,CASHFREE_SHOP_ID:cfShop,CASHFREE_MODE:mode}=process.env;
const hosted=m=>m==='razorpay'||m==='cashfree';
const live=process.env.VERCEL_ENV==='production'||process.env.PRINTMAN_LIVE==='true';
const enabled=(id,m='razorpay')=>m==='cashfree'?!!((!live||mode==='production')&&appId&&cfSecret&&cfShop===id&&id&&['sandbox','production'].includes(mode)):
  !!((!live||key?.startsWith('rzp_live_'))&&m==='razorpay'&&key&&secret&&hook&&sid&&sid===id);
function signed(raw,sig,k,encoding='hex'){
  if(!raw||!k||typeof sig!=='string')return false;
  const expected=Buffer.from(createHmac('sha256',k).update(raw).digest(encoding));
  const input=Buffer.from(sig);
  return input.length===expected.length&&timingSafeEqual(input,expected);
}
const fail=(message,code=409)=>Object.assign(Error(message),{code});
async function call(provider,path,body,requestId){
  const cf=provider==='cashfree';
  const base=cf?(mode==='production'?'https://api.cashfree.com/pg/':'https://sandbox.cashfree.com/pg/'):'https://api.razorpay.com/v1/';
  const headers=cf?{'x-api-version':'2025-01-01','x-client-id':appId,'x-client-secret':cfSecret}:
    {Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64')};
  if(requestId)headers['x-idempotency-key']=requestId;
  try{
    const r=await bounded(base+path,{method:body?'POST':'GET',headers:{...headers,'Content-Type':'application/json'},body:body&&JSON.stringify(body)},6500);
    if(!r.ok){
      console.warn(JSON.stringify({event:'gateway_error',provider,status:r.status,operation:path.split('/')[0]}));
      throw fail(r.status===401?'Shop payment credentials need attention.':'Could not check the gateway. Check payment status before retrying.',502);
    }
    return await r.json();
  }catch(e){
    if(e.code===502)throw e;
    throw fail('Payment service timed out. Check status before paying again.',503);
  }
}
function normalise(p,cf){
  if(!cf)return {...p,rrn:String(p.acquirer_data?.rrn||'')};
  return {id:'cf_'+p.cf_payment_id,order_id:p.order_id,amount:Math.round(Number(p.payment_amount)*100),
    currency:p.payment_currency,method:p.payment_group,rrn:String(p.bank_reference||''),
    status:({SUCCESS:'captured',PENDING:'authorized',FAILED:'failed',USER_DROPPED:'failed',CANCELLED:'failed',NOT_ATTEMPTED:'failed'})[p.payment_status]||'unknown',
    captured:p.is_captured===true,orderAmount:Math.round(Number(p.order_amount)*100)};
}
function routes(app,{sb,h,bad,ok,findOrderByKey,auth}){
  async function shopOpen(o){
    const shop=ok(await sb.from('shops').select('active,plan_kind,plan_until').eq('id',o.shop_id).maybeSingle());
    if(!require('./plans').available(shop))throw bad('Shop unavailable. Please contact the shop.',403);
  }
  const lookup=async id=>ok(await sb.from('orders').select('*').eq('gateway_id',id).maybeSingle());
  function check(o){
    if(!o||!enabled(o.shop_id,o.payment_method)||o.status==='Cancelled')throw bad('Payment unavailable for this order.',409);
  }
  async function confirm(o,p){
    check(o);
    const cf=o.payment_method==='cashfree',amount=Math.round(o.total*100);
    if(!p||!o.gateway_id||p.order_id!==o.gateway_id||!(cf?/^cf_\d+$/:/^pay_[a-zA-Z0-9]+$/).test(p.id)||
      p.currency!=='INR'||p.amount!==amount||(cf&&p.orderAmount!==amount)||Number(p.amount_refunded||0)>0||
      p.status!=='captured'||p.captured!==true)throw bad('Payment not confirmed. Check the amount and capture status.',409);
    if(o.paid&&o.payment_id===p.id)return;
    const update={paid:true,paid_at:new Date().toISOString(),payment_id:p.id,instrument:String(p.method||'').slice(0,24),submitted_utr:null};
    if(/^\d{12}$/.test(p.rrn))update.utr=p.rrn;
    const result=await sb.from('orders').update(update).eq('no',o.no).eq('shop_id',o.shop_id)
      .eq('gateway_id',o.gateway_id).eq('payment_method',o.payment_method).eq('paid',false).neq('status','Cancelled').select('no').maybeSingle();
    if(result.error?.code==='23505')throw bad('Payment reference already assigned. Ask the shop to review it.',409);
    if(!ok(result)){
      const saved=await lookup(o.gateway_id);
      if(!saved?.paid||saved.payment_id!==p.id)throw bad('Payment changed. Check with the shop.',409);
    }
  }
  async function reconcile(o,utr='',eventId=''){
    check(o);
    if(o.paid)return 'paid';
    if(!o.gateway_id)return 'unstarted';
    const cf=o.payment_method==='cashfree';
    const data=await call(o.payment_method,'orders/'+encodeURIComponent(o.gateway_id)+'/payments');
    const rows=cf?data:data.items;
    if(!Array.isArray(rows))throw bad('Invalid gateway response.',502);
    const attempts=rows.filter(p=>p.order_id===o.gateway_id).map(p=>normalise(p,cf));
    const captured=attempts.find(p=>p.status==='captured'&&p.captured===true&&(!eventId||p.id===eventId));
    if(captured){
      if(captured.amount!==Math.round(o.total*100)||captured.currency!=="INR")throw bad("Payment amount or currency mismatch.",409);
      if(utr&&captured.rrn&&captured.rrn!==utr)return 'mismatch';
      if(cf){
        const remote=await call('cashfree','orders/'+encodeURIComponent(o.gateway_id));
        if(remote.order_id!==o.gateway_id||remote.order_currency!=='INR'||Math.round(Number(remote.order_amount)*100)!==Math.round(o.total*100))
          throw bad('Order does not match gateway records.',409);
        if(remote.order_status!=='PAID')return 'pending';
      }
      await confirm(o,captured);return 'paid';
    }
    if(attempts.some(p=>['authorized','created','captured'].includes(p.status)))return 'pending';
    if(attempts.length&&attempts.every(p=>p.status==='failed'))return 'failed';
    return attempts.length?'review':'unstarted';
  }
  app.post('/api/track/:k/reconcile',h(async(q,r)=>{
    const o=await findOrderByKey(q.params.k);
    const state=await reconcile(o);
    if(state==='failed'&&o.submitted_utr&&hosted(o.payment_method)){
      ok(await sb.from('orders').update({submitted_utr:null}).eq('no',o.no).eq('gateway_id',o.gateway_id)
        .eq('paid',false).eq('submitted_utr',o.submitted_utr));
    }
    r.json({state});
  }));
  app.post('/api/track/:k/utr',h(async(q,r)=>{
    const o=await findOrderByKey(q.params.k);
    const utr=String(q.body?.utr||'').trim();
    if(!/^\d{12}$/.test(utr))throw bad('Enter the 12-digit UPI reference.');
    if(o.status==='Cancelled')throw bad('Order cancelled.',409);
    if(o.paid)return r.json({state:'paid'});
    await shopOpen(o);
    const online=hosted(o.payment_method);
    if(!online&&o.payment_method!=='upi')throw bad('No UPI checkout for this order.');
    const state=online?await reconcile(o,utr):'manual';
    if(online&&state==='failed'&&o.submitted_utr){
      ok(await sb.from('orders').update({submitted_utr:null}).eq('no',o.no).eq('gateway_id',o.gateway_id)
        .eq('paid',false).eq('submitted_utr',o.submitted_utr));
    }
    if(!['pending','review','manual'].includes(state))return r.json({state});
    if(o.submitted_utr!==utr){
      let write=sb.from('orders').update({submitted_utr:utr}).eq('no',o.no).eq('paid',false)
        .eq('payment_method',o.payment_method).neq('status','Cancelled');
      if(online)write=write.eq('gateway_id',o.gateway_id);
      write=o.submitted_utr?write.eq('submitted_utr',o.submitted_utr):write.is('submitted_utr',null);
      if(!ok(await write.select('no').maybeSingle()))throw bad('Order changed. Refresh to see the latest payment status.',409);
    }
    r.json({state});
  }));
  app.post('/api/saas/reconcile/:no',auth,h(async(q,r)=>{
    const o=ok(await sb.from('orders').select('*').eq('shop_id',q.auth.sid).eq('no',Number(q.params.no)).maybeSingle());
    if(!o)throw bad('Order not found.',404);
    r.json({state:await reconcile(o)});
  }));
  app.post('/api/track/:k/checkout',h(async(q,r)=>{
    let o=await findOrderByKey(q.params.k);check(o);
    await shopOpen(o);
    if(o.paid||o.items.some(i=>!i.uploadedAt||Date.now()>=i.uploadedAt+900000))throw bad('Checkout unavailable or files expired.',409);
    const amount=Math.round(o.total*100),provider=o.payment_method,cf=provider==='cashfree';
    let session;
    if(o.gateway_id){
      const state=await reconcile(o);
      if(!['unstarted','failed'].includes(state))throw bad(state==='paid'?'Payment received.':'Payment pending. Do not pay again.',409);
      if(cf)session=await call(provider,'orders/'+encodeURIComponent(o.gateway_id));
    }else{
      let gatewayId;
      if(cf){
        gatewayId='pm_'+createHash('sha256').update(o.shop_id+':'+o.request_id).digest('hex').slice(0,30);
        session=await call(provider,'orders',{order_id:gatewayId,order_amount:amount/100,order_currency:'INR',
          customer_details:{customer_id:'pm_'+o.no,customer_phone:o.phone}},o.request_id);
      }else{
        const remote=await call(provider,'orders',{amount,currency:'INR',receipt:'print_'+o.no});
        if(!/^order_[a-zA-Z0-9]+$/.test(remote.id)||remote.amount!==amount||remote.currency!=='INR')throw bad('Invalid gateway order.',502);
        gatewayId=remote.id;
      }
      ok(await sb.from('orders').update({gateway_id:gatewayId}).eq('no',o.no).is('gateway_id',null).eq('paid',false).eq('payment_method',provider).neq('status','Cancelled'));
      o=await findOrderByKey(q.params.k);
    }
    if(!o.gateway_id||o.paid||o.status==='Cancelled'||o.payment_method!==provider)throw bad('Check order status.',409);
    if(cf){
      if(!session?.payment_session_id||session.order_id!==o.gateway_id||session.order_currency!=='INR'||Math.round(session.order_amount*100)!==amount||session.order_status!=='ACTIVE')
        throw bad('Checkout session unavailable. Check payment status.',409);
      return r.json({mode,paymentSessionId:session.payment_session_id});
    }
    r.json({key,order_id:o.gateway_id,amount,currency:'INR'});
  }));
  app.post('/api/track/:k/confirm',h(async(q,r)=>{
    const o=await findOrderByKey(q.params.k);check(o);
    const {razorpay_payment_id:id,razorpay_signature:sig,razorpay_order_id:oid}=q.body;
    if(o.payment_method!=='razorpay'||!o.gateway_id||oid!==o.gateway_id||!/^pay_[a-zA-Z0-9]+$/.test(id)||!signed(o.gateway_id+'|'+id,sig,secret))throw bad('Invalid signature.',401);
    const payment=await call('razorpay','payments/'+id);
    if(payment.id!==id)throw bad('Payment mismatch.',409);
    await confirm(o,normalise(payment,false));r.json({ok:true});
  }));
  app.post('/api/webhooks/razorpay',h(async(q,r)=>{
    if(!signed(q.rawBody,q.get('x-razorpay-signature'),hook))throw bad('Invalid webhook.',401);
    if(['payment.captured','order.paid'].includes(q.body.event)){
      const p=q.body.payload?.payment?.entity;
      if(!p?.order_id||!/^pay_[a-zA-Z0-9]+$/.test(p.id))throw bad('Missing order or payment.');
      const o=await lookup(p.order_id);
      if(o?.payment_method!=='razorpay')throw bad('Unknown order.',404);
      const payment=await call('razorpay','payments/'+p.id);
      if(payment.id!==p.id)throw bad('Payment mismatch.',409);
      await confirm(o,normalise(payment,false));
    }
    r.json({ok:true});
  }));
  app.post('/api/webhooks/cashfree',h(async(q,r)=>{
    const ts=q.get('x-webhook-timestamp');
    if(!/^\d{10,13}$/.test(ts)||!q.rawBody||!signed(ts+q.rawBody,q.get('x-webhook-signature'),cfSecret,'base64'))throw bad('Invalid webhook.',401);
    if(q.body.type==='PAYMENT_SUCCESS_WEBHOOK'){
      const {order,payment}=q.body.data||{};
      if(!order?.order_id||!payment?.cf_payment_id)throw bad('Missing order or payment.');
      const o=await lookup(order.order_id);
      if(o?.payment_method!=='cashfree')throw bad('Unknown order.',404);
      if(await reconcile(o,'','cf_'+payment.cf_payment_id)!=='paid')throw bad('Waiting for capture.',503);
    }
    r.json({ok:true});
  }));
}
module.exports={enabled,hosted,routes};
