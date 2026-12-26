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
  t.onpointerdown=e=>{x=e.clientX};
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
function shortcut(open){
  addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault();if(!document.querySelector('dialog[open]'))open();
    }
  });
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
