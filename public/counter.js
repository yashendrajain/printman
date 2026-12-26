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
  el('p','Token P'+String(o.no).padStart(3,'0')+' · '+o.name,d);
  const method=choice(d,'Payment received by',[['cash','Cash'],['upi','UPI · bank credit confirmed']]);
  const ref=field(d,'Bank reference (12 digits)',o.utr||'');
  const note=el('p',null,d,'co-note');
  method.onchange=()=>{
    ref.parentElement.hidden=method.value==='cash';
    note.textContent=method.value==='cash'?'Press OK only after counting the cash. Check that no UPI payment is pending.':'Check the exact amount in your bank account. A screenshot or UTR alone is insufficient.';
  };
  method.value=o.utr?'upi':'cash';method.onchange();
  const error=el('p','',d,'err');
  const submit=btn('OK · Confirm receipt',d,async()=>{
    submit.disabled=true;
    try{
      await api('/saas/order/'+o.no,{paid:true,method:method.value,utr:ref.value.trim()});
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
    const qty=field(g,'Quantity',1,'number'),rate=field(g,'Price per unit ₹',0,'number'),cost=field(g,'Cost per unit ₹',0,'number');
    const pages=field(g,'Pages per unit',1,'number');
    qty.min=1;qty.step=pages.step=1;
    const i={row,type,custom,qty,rate,cost,pages};
    rows.push(i);
    type.onchange=()=>{
      const n=type.selectedIndex,C=D.costs||{};
      custom.parentElement.hidden=type.value!=='Other';
      rate.value=n<4?(n%2?D.shop.coS:D.shop.bwS):n===6?D.shop.spiral:n===7?D.shop.staple:0;
      const ink=n%2?C.colour:C.black;
      cost.value=n<4?(ink==null||C.paper==null?'':(ink+C.paper).toFixed(2)):n===6?C.spiral??'':n===7?C.staple??'':'';
      pages.value=n<4?1:0;recalc();
    };
    type.onchange();row.oninput=recalc;
    btn('Remove',row,()=>{rows.splice(rows.indexOf(i),1);row.remove();recalc()},'link-remove');
  }
  btn('+ Add service',actions,add,'btn-outline-green');add();
  const method=choice(d,'Payment',[['cash','Cash received'],['upi','UPI received · checked in bank'],['counter','Unpaid · add to queue']]);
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
      quantity:i.qty.valueAsNumber,rate:i.rate.valueAsNumber,cost:i.cost.valueAsNumber,pages:i.pages.valueAsNumber}));
    if(!lines.length||lines.some(i=>!i.name.trim()||![i.quantity,i.rate,i.cost,i.pages].every(Number.isFinite))){
      error.textContent='Complete all line fields. Enter 0 for zero cost.';return;
    }
    const body={lines,method:method.value,name:name.value,phone:phone.value.trim(),reference:ref.value.trim()};
    if(previous!==JSON.stringify(body)){previous=JSON.stringify(body);requestId=crypto.randomUUID()}
    submit.disabled=true;error.textContent='';
    try{
      const sale=await api('/saas/sale',{...body,requestId});
      d.close();
      if(sale.paid)await showReceipt(sale.no);else toast('Queued · P'+String(sale.no).padStart(3,'0'));
      await loadDashboard();
    }catch(e){error.textContent=e.message;submit.disabled=false;if(!d.open)toast(e.message)}
  }
}
function profitPanel(){
  const d=panel('Profit & costs'),C=D.costs||{};
  const period=choice(d,'Period · India time',[['month','This month'],['day','Today'],['week','This week'],['year','This year']]);
  const report=el('section',null,d);
  function display(s){
    report.replaceChildren();
    const net=Math.round((s.inc-s.exp-s.direct)*100)/100;
    for(const [label,value] of [['Collected',s.inc],['Cash',s.cash],['Shop UPI',s.upi],['Razorpay',s.gateway],['Of total, walk-in sales',s.manual],['Average paid bill',s.average],['Direct costs',s.direct],['Other expenses',s.exp],['Estimated operating profit',net]]){
      if(value==null)continue;
      const row=el('div',null,report,'pm-between');el('span',label,row);el('strong',moneyText(value),row);
    }
    el('p',s.uncosted?s.uncosted+' paid orders have no saved cost. Profit may be overstated.':'Margin · '+(s.inc?(100*net/s.inc).toFixed(1)+'%':'—'),report,'co-note');
  }
  display(D.stats);
  period.onchange=async()=>{
    const value=period.value;
    try{const data=await api('/saas/report/'+value);if(period.value===value&&data.inc!=null)display(data)}
    catch(e){if(period.value===value)report.textContent=e.message}
  };
  period.onchange();
  el('h3','Costs for future orders',d);
  el('small','Use rupees per sheet, printed side or binding. Log rent, wages and other overheads under Settings. Do not log supplies twice.',d);
  const inputs={},grid=el('div',null,d,'pm-grid');
  for(const [k,label] of Object.entries({paper:'Paper / sheet',black:'B&W toner / side',colour:'Colour ink / side',staple:'Staple / copy',spiral:'Spiral / copy'})){
    inputs[k]=field(grid,label,C[k]??'','number');
  }
  const err=el('p','',d,'err');
  btn('Save costs',d,async()=>{
    try{
      await api('/saas/costs',Object.fromEntries(Object.entries(inputs).map(([k,i])=>[k,i.valueAsNumber])));
      d.close();await loadDashboard();toast('Cost rates saved');
    }catch(e){err.textContent=e.message}
  },'pri');
}
function board(){
  const d=panel('Print queue');
  d.classList.add('pm-board');
  const content=el('div',null,d,'pm-columns');
  function refresh(){
    content.replaceChildren();
    for(const [key,title] of [['New','Waiting'],['Printing','Printing'],['Ready','Ready for pickup']]){
      const col=el('section',null,content);
      el('h3',title,col);
      const orders=(D?.queue||[]).filter(o=>o.status===key&&!o.waiting);
      if(!orders.length)el('small','No tokens',col);
      for(const o of orders)el('div','P'+String(o.no).padStart(3,'0'),col,'pm-number');
    }
  }
  refresh();
  const poll=setInterval(async()=>{
    if(!d.open||stage!=='dashboard'){clearInterval(poll);d.close();return}
    if(document.hidden)return;
    try{const {queue}=await api('/saas/queue');if(D)D.queue=queue;refresh()}
    catch{content.textContent='Waiting for connection…'}
  },8000);
  d.addEventListener('close',()=>clearInterval(poll));
}
function counterTools(parent){
  const row=el('div',null,parent,'pm-actions');
  if(D.role==='owner'){
    btn('+ New sale',row,quickSale,'pri');
    btn('Profit & costs',row,profitPanel,'btn-outline-green');
  }
  btn('Token board',row,board,'btn-outline-green');
}
