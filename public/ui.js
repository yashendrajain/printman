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
function commands(actions){
  const d=document.createElement('dialog');d.className='pm-menu';d.setAttribute('aria-label','Quick actions');
  const f=document.createElement('input');f.placeholder='Search actions…';d.append(f);
  for(const [name,run] of Object.entries(actions)){
    const b=document.createElement('button');b.textContent=name;
    b.onclick=()=>{d.close();run()};d.append(b);
  }
  f.oninput=()=>{for(const b of d.querySelectorAll('button'))b.hidden=!b.textContent.toLowerCase().includes(f.value.toLowerCase())};
  f.onkeydown=e=>{if(e.key==='Enter')d.querySelector('button:not([hidden])')?.click()};
  d.onclick=e=>{if(e.target===d)d.close()};
  d.onclose=()=>d.remove();document.body.append(d);d.showModal();f.focus();
}
function shortcut(run){
  addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.repeat&&!document.querySelector('dialog[open]')){
      e.preventDefault();run();
    }
  });
}
function commandHint(parent,run,actions){
  const button=btn(/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K',parent,run,'pm-key');
  button.title='Quick actions';button.setAttribute('aria-label','Quick actions');
  button.setAttribute('aria-keyshortcuts','Control+K Meta+K');
  flyout(button,actions);
}
function debounce(fn,ms=280){
  let timer;return (...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),ms)};
}

// Desktop pointer corridor from the trigger to the near edge of the panel.
function flyout(trigger,actions){
  if(!matchMedia('(hover:hover) and (pointer:fine)').matches)return;
  let panel,origin,timer;
  function close(){
    clearTimeout(timer);panel?.remove();panel=null;
    document.removeEventListener('pointermove',move);
  }
  function move(e){
    if(!panel||!trigger.isConnected)return close();
    if(trigger.contains(e.target)||panel.contains(e.target)){
      origin=trigger.contains(e.target)?[e.clientX,e.clientY]:null;
      clearTimeout(timer);timer=null;return;
    }
    if(origin){
      const b=panel.getBoundingClientRect(),[x,y]=origin;
      const fraction=(e.clientY-y)/(b.top-y);
      if(fraction>=0&&fraction<=1&&e.clientX>=x+(b.left-x)*fraction-5&&e.clientX<=x+(b.right-x)*fraction+5)return;
    }
    timer??=setTimeout(close,120);
  }
  trigger.addEventListener('click',close);
  trigger.onpointerenter=()=>{
    if(panel)return;
    const rect=trigger.getBoundingClientRect();
    panel=document.createElement('div');panel.className='pm-menu';
    panel.style.cssText='position:fixed;background:white;width:210px;top:'+(rect.bottom+10)+'px;left:'+Math.max(8,Math.min(innerWidth-220,rect.left-60))+'px';
    for(const [name,action] of actions){
      const b=document.createElement('button');b.textContent=name;b.onclick=()=>{close();action()};panel.append(b);
    }
    document.body.append(panel);document.addEventListener('pointermove',move);
  };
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
