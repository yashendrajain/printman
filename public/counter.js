function field(parent,title,value='',type='text'){
  const label=el('label',title,parent);
  const input=el('input',null,label);
  input.type=type;input.value=value;
  if(type==='number'){input.min='0';input.step='.01';input.inputMode='decimal'}
  return input;
}
function choice(parent,title,options){
  const l=el('label',title,parent),s=el('select',null,l);
  for(const [v,name] of options)s.add(new Option(name,v));
  return s;
}
async function showReceipt(no){
  try{
    const data=await api('/saas/receipt/'+no);
    const d=panel('Receipt PM-'+no);
    renderReceipt(d,data.receipt,data.url);
    const qr=el('img',null,d,'pm-receipt-qr');
    qr.src=data.qr;qr.alt='Scan to open your private receipt';
    el('p','Customer can scan this QR to keep their receipt.',d);
  }catch(e){toast(e.message)}
}
function collect(o){
  const d=panel('Receive '+moneyText(o.total));
  el('p','Order #'+o.no+' · '+o.name,d);
  const method=choice(d,'Payment received by',[['cash','Cash'],['upi','UPI · bank credit confirmed']]);
  const ref=field(d,'Bank reference (12 digits)',o.utr||'');
  const note=el('p',null,d,'co-note');
  method.onchange=()=>{
    ref.parentElement.hidden=method.value==='cash';
    note.textContent=method.value==='cash'?'Press OK only after counting the cash. Check that no UPI payment is pending.':'Check the exact amount in your bank account. A screenshot or UTR alone is insufficient.';
  };
  method.value=o.utr?'upi':'cash';method.onchange();
  const label=el('label',null,d),complete=el('input',null,label);
  complete.type='checkbox';complete.checked=!o.review||!!o.manual;complete.disabled=o.manual;
  if(D.device?.enabled&&o.status==='New'&&!o.manual){
    complete.checked=false;complete.disabled=true;label.hidden=true;
    el('p','Payment confirmation will queue this order for automatic printing.',d,'co-note');
  }
  label.append(' Mark order complete and remove print files');
  if(o.review){method.disabled=true;ref.readOnly=true}
  const error=el('p','',d,'err');
  const submit=btn('OK · Confirm receipt',d,async()=>{
    submit.disabled=true;
    try{
      await api('/saas/order/'+o.no,{paid:true,complete:complete.checked,method:method.value,utr:ref.value.trim()});
      d.close();await showReceipt(o.no);await loadDashboard();
    }catch(e){error.textContent=e.message;submit.disabled=false;if(!d.open)toast(e.message)}
  },'pri');
}
function quickSale(){
  const d=panel('New counter sale');
  const details=el('div',null,d,'pm-grid');
  const name=field(details,'Customer (optional)'),phone=field(details,'Mobile (optional)','','tel');
  const services=['B&W photocopy','Colour copy','B&W print','Colour print','Scan','Lamination','Spiral binding','Stapling','Passport photos','PVC card','Stationery','Online form','Other'];
  const list=el('div',null,d),rows=[];
  const actions=el('div',null,d,'pm-actions');
  const summary=el('div',null,d,'pm-total');
  function recalc(){
    const amount=rows.reduce((a,i)=>a+Math.round(i.rate.value*100)*Number(i.qty.value),0)/100;
    summary.textContent='Total   '+moneyText(amount);
  }
  function add(){
    const row=el('section',null,list,'pm-line');
    const type=choice(row,'Service',services.map(x=>[x,x]));
    const custom=field(row,'Service description');
    const g=el('div',null,row,'pm-grid');
    const qty=field(g,'Quantity',1,'number'),rate=field(g,'Price per unit ₹',0,'number');
    const pages=field(g,'Pages per unit',1,'number');
    qty.min=1;qty.step=pages.step=1;
    const i={row,type,custom,qty,rate,pages};
    rows.push(i);
    type.onchange=()=>{
      const n=type.selectedIndex;
      custom.parentElement.hidden=type.value!=='Other';
      rate.value=n<4?(n%2?D.shop.coS:D.shop.bwS):n===6?D.shop.spiral:n===7?D.shop.staple:0;
      pages.value=n<4?1:0;recalc();
    };
    type.onchange();row.oninput=recalc;
    btn('Remove',row,()=>{rows.splice(rows.indexOf(i),1);row.remove();recalc()},'link-remove');
  }
  btn('+ Add service',actions,add,'btn-outline-green');add();
  const method=choice(d,'Payment',[['cash','Cash received'],['upi','UPI received · checked in bank'],['counter','Unpaid · collect later']]);
  const ref=field(d,'Confirmed UTR');
  const submit=btn('',d,save,'pri');
  method.onchange=()=>{
    ref.parentElement.hidden=method.value!=='upi';
    submit.textContent=method.value==='counter'?'Create unpaid order':'Confirm payment & issue receipt';
  };method.onchange();
  const error=el('p','',d,'err');
  let requestId,previous;
  async function save(){
    const lines=rows.map(i=>({name:i.type.value==='Other'?i.custom.value:i.type.value,
      quantity:i.qty.valueAsNumber,rate:i.rate.valueAsNumber,pages:i.pages.valueAsNumber}));
    if(!lines.length||lines.some(i=>!i.name.trim()||![i.quantity,i.rate,i.pages].every(Number.isFinite))){
      error.textContent='Complete all line fields.';return;
    }
    const body={lines,method:method.value,name:name.value,phone:phone.value.trim(),reference:ref.value.trim()};
    if(previous!==JSON.stringify(body)){previous=JSON.stringify(body);requestId=crypto.randomUUID()}
    submit.disabled=true;error.textContent='';
    try{
      const sale=await api('/saas/sale',{...body,requestId});
      d.close();
      if(sale.paid)await showReceipt(sale.no);else toast('Order #'+sale.no+' saved');
      await loadDashboard();
    }catch(e){error.textContent=e.message;submit.disabled=false;if(!d.open)toast(e.message)}
  }
}
function counterTools(parent){
  if(D.role==='owner')btn('+ New sale',el('div',null,parent,'pm-actions'),quickSale,'pri');
}
