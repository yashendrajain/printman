'use strict';
function toast(message,undo){
  document.querySelector('.pm-toast')?.remove();
  const t=document.createElement('div');
  t.className='pm-toast';t.role='status';t.textContent=message;
  if(undo){
    const b=document.createElement('button');b.textContent='Undo';
    b.onclick=()=>{t.remove();undo()};t.append(b);
  }
  document.body.append(t);
  let x;
  t.onpointerdown=e=>{x=e.clientX;if(e.target===t)t.setPointerCapture?.(e.pointerId)};
  t.onpointerup=e=>{if(Math.abs(e.clientX-x)>48)t.remove()};
  setTimeout(()=>t.remove(),6000);
}
let transition;
function animateView(fn){
  transition?.skipTransition();
  if(!document.startViewTransition||matchMedia('(prefers-reduced-motion: reduce)').matches)return fn();
  transition=document.startViewTransition(fn);
  transition.ready.catch(()=>{});
}
function debounce(fn,ms=280){
  let timer;return (...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),ms)};
}

function panel(title){
  const d=el('dialog',null,document.body,'pm-panel');
  const head=el('div',null,d,'pm-between');
  el('h2',title,head);
  btn('Close',head,()=>d.close(),'pill-ghost');
  d.onclose=()=>d.remove();
  d.showModal();
  return d;
}
function moneyText(n){
  return Number(n||0).toLocaleString('en-IN',{style:'currency',currency:'INR'});
}
function paymentName(m){
  return ({cash:'Cash',counter:'Counter',upi:'UPI',razorpay:'Razorpay',cashfree:'Cashfree'})[m]||m;
}
function renderReceipt(parent,receipt,link){
  const box=el('section',null,parent,'pm-receipt');
  const {seller,lines,no,total,method,date,instrument,reference}=receipt;
  const rLogo=el('img',null,box,'pm-logo');
  rLogo.src='/logo.png';rLogo.alt='Printman';
  rLogo.style.cssText='height:34px;display:block;margin-bottom:8px';
  el('small','PAYMENT RECEIPT',box);
  el('h2',seller.name,box);
  el('div',[seller.address,seller.city,seller.pincode].filter(Boolean).join(', '),box);
  if(seller.phone)el('div','Tel. '+seller.phone,box);
  const pair=(a,b,style='')=>{
    const row=el('div',null,box,'pm-between '+style);
    el('span',a,row);el('strong',b,row);
  };
  pair('Receipt PM-'+no,'PAID','pm-total');
  pair('Collected',new Date(date).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST');
  pair('Method',[paymentName(method),instrument?.toUpperCase()].filter(Boolean).join(' · '));
  if(reference)pair('Reference',reference);
  el('hr',null,box);
  lines.forEach(l=>pair(l.label+' · '+l.quantity+' × '+moneyText(l.rate),moneyText(l.amount)));
  pair('Amount received',moneyText(total),'pm-total');
  pair('Balance',moneyText(0));
  el('small','Thank you for your order · Payment receipt',box);
  const buttons=el('div',null,box,'pm-actions');
  btn('Print / Save PDF',buttons,()=>{
    const copy=box.cloneNode(true);
    copy.querySelector('.pm-actions').remove();
    const frame=el('iframe',null,document.body);
    frame.style.cssText='position:fixed;width:1px;height:1px;bottom:0;border:0';
    const doc=frame.contentDocument;
    doc.title='Printman PM-'+no;
    const css=doc.createElement('style');
    css.textContent='body{font:14px system-ui;color:#111;max-width:520px;margin:auto;overflow-wrap:anywhere}.pm-between{display:flex;justify-content:space-between;gap:12px;margin:10px 0}.pm-total{font-size:17px;font-weight:bold}strong{text-align:right}';
    doc.head.append(css);doc.body.append(copy);
    frame.contentWindow.focus();frame.contentWindow.print();
    setTimeout(()=>frame.remove(),90000);
  },'pri');
  const url=link||location.href;
  btn('Share receipt',buttons,async()=>{
    try{
      if(navigator.share)await navigator.share({title:'Receipt PM-'+no,url});
      else {await navigator.clipboard.writeText(url);toast('Private receipt link copied')}
    }catch(e){if(e.name!=='AbortError')el('p',url,buttons)}
  },'btn-outline-green');
  return box;
}
