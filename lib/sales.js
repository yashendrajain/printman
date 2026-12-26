const crypto=require('node:crypto');
const round=n=>Math.round(n*100)/100;
function money(n){
  return typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1000000&&round(n)===n;
}
function printCost(list,costs={}){
  let sum=0;
  for(const i of list){
    const ink=costs[i.color?'colour':'black'];
    const binding=i.bind==='none'?0:costs[i.bind];
    if(![ink,binding,costs.paper].every(money))return null;
    sum+=i.copies*(i.pages*ink+Math.ceil(i.pages/(i.duplex?2:1))*costs.paper+binding);
  }
  return round(sum);
}
function receipt(o,shop){
  if(!o.paid||o.status==='Cancelled')return null;
  const {name,address,city,pincode,phone}=o.seller||shop;
  return {no:o.no,seller:{name,address,city,pincode,phone},date:o.paid_at||o.at,
    total:Number(o.total),method:o.payment_method,instrument:o.instrument,
    reference:o.payment_id||o.utr||'',lines:(o.items||[]).map(i=>({
      label:o.manual?i.name:[i.color?'Colour':'B&W',i.duplex?'duplex':'single side',
        i.pages+' pg',i.bind!=='none'?i.bind:''].filter(Boolean).join(' · '),
      quantity:i.copies,amount:i.amount,rate:o.manual?i.rate:round(i.amount/i.copies)
    }))};
}
function register(app,{auth,h,sb,ok,bad,uuid,QR}){
  app.get('/api/saas/report/:period',auth,h(async(q,r)=>{
    if(!['day','week','month','year'].includes(q.params.period))throw bad('Invalid period.');
    r.json(ok(await sb.rpc('pm_report',{sid:q.auth.sid,period:q.params.period})));
  }));
  app.post('/api/saas/costs',auth,h(async(q,r)=>{
    const costs={};
    for(const field of ['paper','black','colour','spiral','staple']){
      if(!money(q.body[field]))throw bad('Enter each cost with up to two decimal places.');
      costs[field]=q.body[field];
    }
    ok(await sb.from('shops').update({costs}).eq('id',q.auth.sid));
    r.json({ok:true});
  }));
  app.post('/api/saas/sale',auth,h(async(q,r)=>{
    const {lines,method,requestId,reference,name,phone}=q.body;
    if(!uuid.test(requestId)||!Array.isArray(lines)||!lines.length||lines.length>50||
        !['cash','upi','counter'].includes(method))throw bad('Check the sale details.');
    if(phone&&!/^\d{10}$/.test(phone))throw bad('Use 10 digits or leave phone blank.');
    if(method==='upi'&&!/^\d{12}$/.test(reference))throw bad('Check bank credit and enter the 12-digit UTR.');
    const items=lines.map(i=>{
      const label=String(i.name||'').trim();
      if(!label||label.length>80||!Number.isInteger(i.quantity)||i.quantity<1||i.quantity>10000||
         !money(i.rate)||!money(i.cost)||!Number.isInteger(i.pages)||i.pages<0||i.pages>2000)
        throw bad('Check line name, quantity, price, pages and cost.');
      return {name:label,copies:i.quantity,rate:i.rate,pages:i.pages,amount:round(i.rate*i.quantity)};
    });
    const total=round(items.reduce((sum,i)=>sum+i.amount,0));
    const direct_cost=round(lines.reduce((sum,i)=>sum+i.quantity*i.cost,0));
    if(total<=0||total>1e7)throw bad('Check total amount.');
    const paid=method!=='counter';
    const request_hash=crypto.createHash('sha256').update(JSON.stringify(q.body)).digest('hex');
    const sale={manual:true,shop_id:q.auth.sid,name:String(name||'').trim().slice(0,60)||'Walk-in',phone:phone||'',
      items,direct_cost,total,pay_amount:total,payment_method:method,paid,paid_at:paid?new Date().toISOString():null,
      received_by:paid?q.auth.uid:null,utr:method==='upi'?reference:null,status:paid?'Delivered':'New',request_id:requestId,request_hash};
    const res=await sb.from('orders').insert(sale).select('no,paid').single();
    if(res.error?.code==='23505'){
      const old=ok(await sb.from('orders').select('no,paid,request_hash').eq('shop_id',q.auth.sid).eq('request_id',requestId).maybeSingle());
      if(old?.request_hash===request_hash)return r.json({no:old.no,paid:old.paid});
      throw bad('This UTR or sale ID was already used.',409);
    }
    const saved=ok(res);
    r.json({no:saved.no,paid:saved.paid});
  }));
  app.get('/api/saas/receipt/:no',auth,h(async(q,r)=>{
    const o=ok(await sb.from('orders').select('*').eq('shop_id',q.auth.sid).eq('no',Number(q.params.no)).maybeSingle());
    if(!o?.paid||o.status==='Cancelled')throw bad('Payment has not been recorded.',409);
    const origin=process.env.APP_ORIGIN||('https://'+process.env.VERCEL_URL);
    const url=origin+'/?shop='+encodeURIComponent(q.auth.shop.slug)+'#'+o.key;
    r.json({receipt:receipt(o,q.auth.shop),url,qr:await QR.toDataURL(url,{width:250,margin:2})});
  }));
}
module.exports={register,printCost,receipt};
