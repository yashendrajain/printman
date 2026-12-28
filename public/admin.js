
const $ = id => document.getElementById(id);
const TOKEN_KEY = 'printman_saas_token';
try{localStorage.removeItem(TOKEN_KEY)}catch{}
let membership=null,signup=false,trialTimer,endTimer,trialKey='';
const trialCutoff=Date.parse('2026-12-31T00:00:00+05:30');
function plansDialog(reminder=false){
  if(document.querySelector('dialog.pm-plans[open]'))return;
  const trial=membership?.kind==='trial';
  const d=panel(reminder?'You’re using the trial version':'Choose your Printman plan');
  d.classList.add('pm-plans');
  if(trial)el('p','Trial ends on 30 December 2026 at 11:59 PM IST. All unpaid trial logins for this shop will be deleted after that. Activate a plan before the deadline to keep access.',d,'pm-deadline');
  el('p','Every plan includes QR orders, billing, sales reports and Printman Connect.',d);
  for(const [term,amount,saving] of [[1,'2,500',''],[2,'4,500','Save ₹500'],[3,'6,000','Best value · Save ₹1,500']]){
    const a=el('a',null,d,'pm-offer'+(term===3?' best':''));
    a.href='/api/plans/'+term;a.target='_blank';a.rel='noopener noreferrer';
    const left=el('div',null,a);
    el('b',term+(term===1?' year':' years')+' · ₹'+amount,left);
    if(saving)el('small',saving,left);
    el('span','WhatsApp ↗',a);
  }
  el('small','Choose a plan to open WhatsApp with your purchase request. Tap Send there. Printman activates your plan after payment is verified.',d);
  if(trial)btn('Continue trial',d,()=>d.close(),'pri').style.width='100%';
}
function setMembership(m,opening=false){
  if(!m)return;
  const wasTrial=membership?.kind==='trial';
  membership=m;
  clearTimeout(endTimer);
  const remaining=Date.parse(m.until)-m.serverTime;
  if(Number.isFinite(remaining)&&remaining>0&&remaining<2147483647){
    endTimer=setTimeout(async()=>{
      try{const me=await api('/saas/me');setMembership(me.membership)}
      catch{if(membership)signOut(false)}
    },remaining+50);
  }
  if(m.kind!=='trial'){clearTimeout(trialTimer);trialKey='';if(wasTrial)document.querySelector('.pm-plans[open]')?.close();return}
  const key='pm-trial-'+m.id+'-'+m.firstOpen;
  if(key===trialKey)return;
  trialKey=key;
  const delay=Math.max(0,Date.parse(m.firstOpen)+300000-m.serverTime);
  if(opening&&delay>0){
    try{if(!localStorage.getItem(key)){plansDialog();localStorage.setItem(key,'seen')}}catch{plansDialog()}
  }
  function remind(){
    if(trialKey!==key)return;
    try{if(sessionStorage.getItem(key))return}catch{}
    if(document.hidden||document.querySelector('dialog[open]')){trialTimer=setTimeout(remind,3000);return}
    plansDialog(true);
    try{sessionStorage.setItem(key,'yes')}catch{}
  }
  trialTimer=setTimeout(remind,delay);
}
function subscriptionSettings(v){
  if(!membership||D.role!=='owner')return;
  const box=el('section',null,v);
  el('h2','Subscription',box);
  const m=membership;
  const expiry=m.until?new Date(m.until).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'';
  el('p',m.kind==='trial'?'Trial · Ends 30 December 2026 at 11:59 PM IST':m.kind==='paid'?'Paid · '+m.years+' year plan · Expires '+expiry+' IST':'Existing shop account',box);
  el('small','Shop ID · '+m.id,box).style.display='block';
  btn('View plans',box,()=>plansDialog(),'pri');
  const mail=el('section',null,v);
  function update(){
    mail.replaceChildren();el('h2','New order emails',mail);
    el('p','Get the customer name, order number and amount for new online orders. Documents are never attached.',mail);
    if(!m.emailReady)el('p','Delivery is paused until the administrator configures the email sender.',mail,'pm-deadline');
    if(m.alertEmail){
      el('p','Verified · '+m.alertEmail,mail);
      const off=btn('Turn off emails',mail,async()=>{
        off.disabled=true;
        try{await api('/saas/alerts',{disable:true});m.alertEmail='';update()}catch(e){toast(e.message);off.disabled=false}
      });return;
    }
    const form=el('form',null,mail);
    const input=el('input',null,el('label','Shop email',form));input.type='email';input.required=true;input.autocomplete='email';
    const code=el('input',null,form);code.placeholder='Code from your email';code.autocomplete='one-time-code';code.inputMode='numeric';code.hidden=true;
    const go=el('button','Send code',form,'pri');go.type='submit';go.style.marginTop='10px';
    form.onsubmit=async e=>{
      e.preventDefault();go.disabled=true;
      try{
        const out=await api('/saas/alerts',{email:input.value,code:code.value});
        if(out.otp){form.dataset.dirty='true';code.hidden=false;code.required=true;input.readOnly=true;go.textContent='Verify and enable';code.focus()}
        else{m.alertEmail=out.alertEmail;update()}
      }catch(e){toast(e.message)}finally{go.disabled=false}
    };
  }
  update();
}

let stage = 'welcome'; // welcome | login | forgot | onboarding | dashboard
let tab = 'Dashboard'; // Dashboard | Orders | Customers | QR | Settings
let D = null, msg = '', okMsg = '', q = '', custQ = '', orderRange = 'today', frame = null, pollTimer = null, loginEmailVal = '';

const el = (t, text, p, c) => {
  const e = document.createElement(t);
  if (text != null) e.textContent = text;
  if (c) e.className = c;
  if (p) p.append(e);
  return e;
};
const btn = (t, p, f, c) => {
  const b = el('button', t, p, c);
  b.type = 'button';
  b.onclick = f;
  return b;
};
const svg = (html, p, c) => {
  const w = document.createElement('span');
  if (c) w.className = c;
  w.innerHTML = html;
  if (p) p.append(w);
  return w;
};
const rs = v => {
  const n = Math.round(Number(v || 0) * 100) / 100;
  return (n < 0 ? '-₹' : '₹') + Math.abs(n);
};

const ICO = {
  printer: `<svg viewBox="0 0 300 145" fill="none" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="150" cy="116" rx="108" ry="18" fill="#e9d889" fill-opacity="0.35"/>
    <rect x="74" y="6" width="152" height="66" rx="14" fill="#f3cb3b"/>
    <rect x="74" y="44" width="152" height="28" rx="10" fill="#dfc04a"/>
    <rect x="86" y="16" width="30" height="28" rx="5" fill="#caa841"/>
    <circle cx="95" cy="24" r="3" fill="#268018"/><circle cx="95" cy="34" r="3" fill="#fef08a"/>
    <rect x="134" y="24" width="52" height="6" rx="3" fill="#b79634" opacity=".65"/>
    <rect x="98" y="56" width="104" height="12" rx="6" fill="#685b2c"/>
    <rect x="108" y="62" width="84" height="68" rx="3" fill="#fff" stroke="#e5e7eb"/>
    <circle cx="134" cy="92" r="16" fill="#268018"/>
    <path d="M134 92 L134 76 A16 16 0 0 1 148 100 Z" fill="#f5c518"/>
    <circle cx="134" cy="92" r="6" fill="#fff"/>
    <rect x="158" y="78" width="24" height="5" rx="2.5" fill="#9ca3af"/>
    <rect x="158" y="88" width="20" height="4" rx="2" fill="#d1d5db"/>
    <rect x="158" y="97" width="22" height="4" rx="2" fill="#d1d5db"/>
    <rect x="120" y="114" width="60" height="4" rx="2" fill="#e5e7eb"/>
  </svg>`,
  dash: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
  orders: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
  users: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  qr: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14h1v1h-1zM17 17h4v4h-4zM14 20h1v1h-1z"/></svg>`,
  settings: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`
};

async function api(path, body, method) {
  const headers = { 'Content-Type': 'application/json' };

  const r = await fetch('/api' + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers,signal:AbortSignal.timeout(20000),
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => {throw Error('Unexpected server response. Retry.');});
  if (!r.ok) {
    if(r.status===402){
      if(path.startsWith('/saas/'))signOut(false);
      plansDialog();
    }
    if ((r.status === 401||r.status===403&&j.error==='Access denied.') && path.startsWith('/saas/')) {
      signOut(false);
    }
    throw Error(j.error || 'Network problem. Try again.');
  }
  return j;
}

function signOut(goLogin = true) {
  clearTimeout(trialTimer);clearTimeout(endTimer);trialKey='';membership=null;signup=false;
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  ++revision;
  if(goLogin)api('/auth/logout',{}).catch(()=>toast('Could not end server session. Reconnect and retry.'));
  tab='Dashboard';page=0;q=custQ='';

  D = null;

  clearInterval(pollTimer);
  stage = goLogin ? 'login' : 'welcome';
  render();
}

let page=0,revision=0;
let saving=false,refreshRows=null,mutations=0;
async function loadDashboard(focus=false,background=false){
  if(saving||mutations)return;
  const id=++revision,oldTab=tab;
  const kind=tab==='Customers'?'customers':tab==='Settings'?'expenses':'orders';
  const term=tab==='Orders'?q:tab==='Customers'?custQ:'';
  const partial=tab==='Orders'&&D?.role&&stage==='dashboard'&&Array.isArray(D.orders);
  const params=new URLSearchParams({kind,term,page,period:tab==='Orders'?orderRange:'all'});
  if(partial)params.set('only','orders');
  const data=await api('/saas/dashboard?'+params);
  const result=partial?{...D,...data}:data;
  if(id!==revision||tab!==oldTab||stage!=='dashboard')return;
  if(saving||mutations||tab==='Settings'&&document.querySelector('.saas-content [data-dirty]'))return;
  if(background&&(document.activeElement.matches('input,textarea,select')||document.querySelector('dialog[open],.ord-card button:disabled,.ord-card :active')))return;
  setMembership(result.membership);
  if(background&&!partial&&JSON.stringify({...D,membership:null})===JSON.stringify({...result,membership:null}))return;
  const patch=background&&partial&&refreshRows&&D.more===result.more&&D.reviews===result.reviews;
  if(background&&result.reviews>D.reviews)toast('New UPI reference received. Check UPI review.');
  D=result;
  if(D.role==='staff')tab='Orders';
  if(patch&&refreshRows())return;
  render();
  if(focus){
    const input=document.querySelector('.saas-content input');
    if(input){input.focus({preventScroll:true});input.setSelectionRange(input.value.length,input.value.length)}
  }
}
function changeTab(key){
  if(stage!=='dashboard')return;
  if(saving||mutations)return toast('Saving changes…');
  if(tab==='Settings'&&document.querySelector('[data-dirty]')&&!confirm('Discard unsaved changes?'))return;
  tab=key;page=0;q=custQ=msg=okMsg='';
  animateView(render);loadDashboard().catch(e=>toast(e.message));
}
function searchPage(input,set){
  const search=debounce(()=>{if(input.isConnected)loadDashboard(true).catch(e=>toast(e.message))});
  input.oninput=()=>{++revision;set(input.value);page=0;search()};
}
async function optimistic(o,status){
  o=D.orders.find(row=>row.no===o.no);
  if(!o||o.pending||mutations)return;
  const old=o.status;
  const card=document.querySelector('[data-order="'+o.no+'"]');
  ++revision;++mutations;o.status=status;o.pending=true;
  if(card){
    card.setAttribute('aria-busy','true');
    card.querySelector('.pm-stage').textContent=status+' …';
    card.querySelectorAll('button').forEach(b=>b.disabled=true);
  }
  try{await api('/saas/order/'+o.no,{status});toast('Order #'+o.no+' · '+status)}
  catch(e){o.status=old;toast(e.message)}
  finally{
    --mutations;delete o.pending;
    if(card?.isConnected){delete card.dataset.signature;refreshRows?.()}
  }
}

async function act(fn, successText) {
  if(saving||mutations||tab==='Settings'&&document.querySelector('[data-dirty]'))return toast('Save your changes first.');
  msg = ''; okMsg = '';
  try {
    ++revision;++mutations;
    try{await fn()}finally{--mutations}
    if (successText) okMsg = successText;
    await loadDashboard();
  } catch (x) {
    msg = x.message;
    if(tab==='Settings')toast(msg);else render();
  }
}

// Direct Print: builds one PDF containing all copies in memory (NO manual download)
async function directPrint(orderNo, i, openTabOnly = false) {
  msg = ''; okMsg = '';
  const { url } = await api(`/saas/file/${orderNo}/${i.id}`);
  const download=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(30000)});
  if(!download.ok)throw Error('File expired or download failed.');
  const bytes=await download.arrayBuffer();
  if(!window.PDFLib)throw Error('Print library unavailable. Reload the page.');
  const { PDFDocument } = PDFLib;
  const out = await PDFDocument.create();
  if(i.layout)out.catalog.getOrCreateViewerPreferences().setPrintScaling(PDFLib.PrintScaling.None);
  if (i.type === 'image/jpeg') {
    const im = await out.embedJpg(bytes);
    const size = i.land ? [842, 595] : [595, 842];
    const k = Math.min((size[0] - 36) / im.width, (size[1] - 36) / im.height);
    for (let c = 0; c < i.copies; c++) {
      out.addPage(size).drawImage(im, {
        x: (size[0] - im.width * k) / 2,
        y: (size[1] - im.height * k) / 2,
        width: im.width * k,
        height: im.height * k
      });
      if (i.duplex && c < i.copies - 1) out.addPage(size);
    }
  } else {
    const src = await PDFDocument.load(bytes);
    const totalP = src.getPageCount();
    const fromIdx = Math.max(0, Math.min(totalP - 1, (Number(i.pageFrom) || 1) - 1));
    const toIdx = Math.max(fromIdx, Math.min(totalP - 1, (Number(i.pageTo) || totalP) - 1));
    const rangeIndices = [];
    for (let p = fromIdx; p <= toIdx; p++) rangeIndices.push(p);
    for (let c = 0; c < i.copies; c++) {
      const copied = await out.copyPages(src, rangeIndices);
      copied.forEach(p => out.addPage(p));
      if (i.duplex && rangeIndices.length % 2 && c < i.copies - 1) out.addPage();
    }
  }
  const blobUrl = URL.createObjectURL(new Blob([await out.save()], { type: 'application/pdf' }));
  setTimeout(()=>URL.revokeObjectURL(blobUrl),120000);
  if (openTabOnly) {
    window.open(blobUrl, '_blank');
    return;
  }
  frame?.remove();
  frame = el('iframe', null, document.body);
  frame.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;border:0';
  frame.onload = () => setTimeout(() => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); }
    catch { window.open(blobUrl, '_blank'); }
  }, 300);
  frame.src = blobUrl;
}

function slugifyLocal(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
}

/* ── STAGE 1: WELCOME ── */
function renderWelcome(root) {
  const wrap = el('div', null, root, 'saas-auth-wrap');
  const card = el('div', null, wrap, 'saas-auth-card');
  card.style.textAlign = 'center';
  const wLogo = el('img', null, card, 'pm-logo');
  wLogo.src = '/logo.png';
  wLogo.alt = 'Printman';
  wLogo.style.cssText = 'height:46px;display:block;margin:0 auto 12px';
  svg(ICO.printer, card, 'saas-hero-illu');
  el('h1', 'Hi Printman', card, 'saas-title');
  el('p', 'Digital printing management software for modern print shops. Manage orders, direct print from PC or phone, track repeat customers, and get your own shop QR.', card, 'saas-sub');

  const feats = el('div', null, card, 'saas-features');
  [['Shop QR', 'Unique link'], ['Direct Print', 'No downloads'], ['15-Min Auto', 'File delete']].forEach(([a, b]) => {
    const f = el('div', null, feats, 'saas-feat');
    el('b', a, f);
    el('span', b, f);
  });

  const next = btn('Next →', card, () => { msg = ''; okMsg = ''; stage = 'login'; render(); }, 'pri');
  next.style.width = '100%';
  next.style.padding = '14px';
  next.style.fontSize = '1rem';
  btn('View subscription plans',card,()=>plansDialog(),'link-btn').style.marginTop='14px';
}

/* ── STAGE 2: SHOP ACCESS ── */
function renderLogin(root) {
  const wrap = el('div', null, root, 'saas-auth-wrap');
  const card = el('div', null, wrap, 'saas-auth-card');
  btn('← Back', card, () => { stage = 'welcome'; render(); }, 'link-btn');
  const lLogo = el('img', null, card, 'pm-logo');
  lLogo.src = '/logo.png';
  lLogo.alt = 'Printman';
  lLogo.style.cssText = 'height:40px;display:block;margin:6px auto 12px';
  el('h1',signup?'Create shop account':'Shopkeeper Sign In', card, 'saas-title').style.fontSize = '1.55rem';
  el('p',signup?'Verify your email to start your trial and get new order alerts. You can turn emails off in Settings.':'Sign in to manage your print shop.',card,'saas-sub');
  if(signup)el('p','Trial ends 30 December 2026 at 11:59 PM IST. Unpaid trial logins will be deleted after that.',card,'pm-deadline');

  if (msg) el('p', msg, card, 'err');
  if (okMsg) el('p', okMsg, card, 'saas-demo-box');

  const form = el('form', null, card);
  form.autocomplete = 'on';

  const l1 = el('label', 'Login ID', form);
  l1.htmlFor = 'loginEmail';
  const email = el('input', null, form);
  email.id = 'loginEmail';
  email.name = 'email';
  email.type = 'text';
  email.placeholder = 'Enter your login ID or email';
  email.autocomplete = 'username';
  email.value = loginEmailVal;
  email.required = true;
  email.oninput = () => { loginEmailVal = email.value; };

  const l2 = el('label', 'Password', form);
  l2.htmlFor = 'loginPw';
  const pwWrap = el('div', null, form);
  pwWrap.style.cssText = 'position:relative;display:flex;align-items:center;margin-top:8px';
  const pw = el('input', null, pwWrap);
  pw.id = 'loginPw';
  pw.name = 'password';
  pw.type = 'password';
  pw.placeholder = 'Enter your password';
  pw.autocomplete = 'current-password';
  pw.required = true;
  pw.style.cssText = 'margin-top:0;padding-right:68px;position:relative;z-index:2';

  const eye = btn('Show', pwWrap, () => {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    eye.textContent = show ? 'Hide' : 'Show';
    pw.focus();
  }, 'link-btn');
  eye.style.cssText = 'position:absolute;right:8px;top:50%;transform:translateY(-50%);z-index:3;font-size:0.8rem;padding:4px 8px';

  const codeLabel=el('label','Email verification code',form);
  codeLabel.hidden=true;
  const code=el('input',null,codeLabel);
  code.autocomplete='one-time-code';code.inputMode='numeric';code.maxLength=10;
  if(signup){
    l1.textContent='Shop email';email.type='email';email.autocomplete='email';email.placeholder='you@example.com';
    pw.autocomplete='new-password';pw.minLength=10;pw.placeholder='Minimum 10 characters';
  }
  const go = el('button', signup?'Send verification code':'Sign In →', form, 'pri');
  go.type = 'submit';
  go.style.width = '100%'; go.style.marginTop = '16px'; go.style.padding = '13px';

  form.onsubmit = async e => {
    e.preventDefault();
    msg = ''; okMsg = '';
    loginEmailVal = email.value.trim();
    go.disabled = true; go.textContent = signup?(code.required?'Verifying…':'Sending code…'):'Signing in…';
    try {
      const res = await api(signup?'/auth/signup':'/auth/login', { email: loginEmailVal, password:pw.value,code:code.value.trim() });
      if(res.otp){
        codeLabel.hidden=false;code.required=true;email.readOnly=pw.readOnly=true;
        go.disabled=false;go.textContent='Verify code';code.focus();return;
      }

      signup=false;setMembership(res.membership,true);
      if (!res.shop.onboarded) {
        D = { shop: res.shop };
        stage = 'onboarding';
        render();
      } else {
        stage = 'dashboard';
        await loadDashboard();
        startPoll();
      }
    } catch (x) {
      if(code.required&&stage==='login'){toast(x.message);go.disabled=false;go.textContent='Verify code';code.select();return}
      msg = x.message;stage='login';
      render();
    }
  };

  const row = el('div', null, card, 'row');
  row.style.justifyContent = 'center'; row.style.marginTop = '12px';
  if(signup||Date.now()<trialCutoff)btn(signup?'Back to sign in':'Create account',row,()=>{signup=!signup;msg='';render()},'link-btn');
  btn('Plans',row,()=>plansDialog(),'link-btn');
  if(!signup)btn('Forgot password?', row, () => { msg = ''; okMsg = ''; stage = 'forgot'; render(); }, 'link-btn');
}

/* ── STAGE 2B: FORGOT PASSWORD ── */
function renderForgot(root) {
  const wrap = el('div', null, root, 'saas-auth-wrap');
  const card = el('div', null, wrap, 'saas-auth-card');
  btn('← Back to Sign In', card, () => { msg = ''; okMsg = ''; stage = 'login'; render(); }, 'link-btn');
  el('h1', 'Forgot Password', card, 'saas-title').style.fontSize = '1.5rem';
  el('p', 'Enter your registered email ID. The Printman administrator will verify and issue a new temporary password.', card, 'saas-sub');

  if (msg) el('p', msg, card, 'err');
  if (okMsg) el('div', okMsg, card, 'saas-demo-box');

  const lbl = el('label', 'Registered Email ID', card);
  const em = el('input', null, lbl);
  em.type = 'email'; em.placeholder = 'yourshop@email.com';

  const send = btn('Request Password Reset', card, async () => {
    msg = ''; okMsg = '';
    try {
      const r = await api('/auth/forgot', { email: em.value.trim() });
      okMsg = r.message;
      render();
    } catch (x) {
      msg = x.message;
      render();
    }
  }, 'pri');
  send.style.width = '100%'; send.style.marginTop = '14px'; send.style.padding = '13px';
}

/* ── STAGE 3: SHOP ONBOARDING ── */
function renderOnboarding(root) {
  const s = D?.shop || {};
  const wrap = el('div', null, root, 'saas-auth-wrap');
  const card = el('div', null, wrap, 'saas-auth-card wide');
  el('div', 'Step 1 of 1 • Shop Setup', card, 'saas-brand');
  el('h1', 'Set up your print shop', card, 'saas-title').style.fontSize = '1.55rem';
  el('p', 'Fill in your shop details to generate your unique customer QR code and open your Printman dashboard.', card, 'saas-sub');

  if (msg) el('p', msg, card, 'err');

  const g = el('div', null, card, 'form-grid two');
  const inp = {};
  const field = (key, label, ph, type = 'text', val = '') => {
    const l = el('label', label, g);
    const i = el(key==='address'?'textarea':'input', null, l);
    if(key==='address'){i.rows=3;i.maxLength=200;i.autocomplete='street-address';l.style.gridColumn='1/-1'}else i.type = type; i.placeholder = ph; i.value = val || '';
    if(key==='pincode'){i.autocomplete='postal-code';i.inputMode='numeric';i.maxLength=6}
    if(key==='city')i.autocomplete='address-level2';
    inp[key] = i;
    return i;
  };
  field('name', 'Store name *', 'e.g. Jain Print Hub', 'text', s.name);
  field('owner_name', 'Shop owner name *', 'Full name', 'text', s.owner_name);
  field('owner_age', 'Owner age *', 'e.g. 28', 'number', s.owner_age || '');
  field('phone', 'Shop contact mobile *', '10-digit mobile', 'tel', s.phone);
  field('city', 'City', 'e.g. Ahmedabad', 'text', s.city);
  field('pincode', 'Pincode', 'e.g. 380009', 'text', s.pincode);
  const addr = field('address', 'Full shop address *', 'Street, shop no., landmark', 'text', s.address);
  addr.parentElement.style.gridColumn = '1 / -1';
  field('upi', 'UPI ID (optional · enables QR checkout)', 'e.g. shop@upi', 'text', s.upi);
  const slugInp = field('slug', 'Unique shop link code *', 'e.g. jain-print-hub', 'text', s.slug);

  inp.name.oninput = () => {
    if (!slugInp.dataset.touched) slugInp.value = slugifyLocal(inp.name.value);
  };
  slugInp.oninput = () => { slugInp.dataset.touched = '1'; };

  const save = btn('Complete Setup & Open Dashboard →', card, async () => {
    msg = '';
    save.disabled = true; save.textContent = 'Saving…';
    try {
      await api('/saas/onboarding', {
        name: inp.name.value,
        owner_name: inp.owner_name.value,
        owner_age: inp.owner_age.value?Number(inp.owner_age.value):undefined,
        phone: inp.phone.value,
        city: inp.city.value,
        pincode: inp.pincode.value,
        address: inp.address.value,
        upi: inp.upi.value,
        slug: inp.slug.value
      });
      stage = 'dashboard';
      tab = 'Dashboard';
      await loadDashboard();
      startPoll();
    } catch (x) {
      stage='onboarding';toast(x.message);save.disabled=false;save.textContent='Complete Setup & Open Dashboard →';
    }
  }, 'pri');
  save.style.width = '100%'; save.style.marginTop = '18px'; save.style.padding = '14px';
}

/* ── DASHBOARD TABS ── */
function renderDashTab(v) {
  const s = D.shop;
  const customers=D.customers||[];
  const {inc,exp,dues,pagesMonth,repeats}=D.stats;

  el('p','Collected today · '+rs(D.stats.today),v);
  const kpi = el('div', null, v, 'kpi-grid');
  [
    ['Received this month', rs(inc), true],
    ['Pages ordered (month)', pagesMonth, false],
    ['Unpaid dues', rs(dues), false],
    ['Repeat customers', repeats, false],
    ['Total customers', D.stats.customers, false],
    ['Budget left', s.budget ? rs(s.budget - exp) : 'Not set', false]
  ].forEach(([lbl, val, accent]) => {
    const c = el('div', null, kpi, 'kpi-card' + (accent ? ' accent' : ''));
    el('small', lbl, c);
    el('div', String(val), c, 'kpi-val');
  });

  const row = el('div', null, v, 'saas-bento-row');

  // 7-day bar chart
  const chCard = el('section', null, row);
  el('h2', 'Revenue — last 7 days', chCard);
  const days = [...Array(7)].map((_, n) => {
    const d = new Date(); d.setDate(d.getDate() - 6 + n);
    return [d,D.stats.days?.[d.toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'})]||0];
  });
  const max = Math.max(1, ...days.map(d => d[1]));
  const ch = el('div', null, chCard, 'chart');
  days.forEach(([d, n]) => {
    const b = el('div', null, ch);
    el('span', rs(n), b);
    el('i', null, b).style.height = Math.max(3, (n / max) * 105) + 'px';
    el('span', d.toLocaleDateString('en-IN', { weekday: 'short' }), b);
  });

  // Top Repeat Customers
  const tcCard = el('section', null, row);
  el('h2', 'Top repeat customers', tcCard);
  if (!customers.length) {
    el('p', 'Customer name & phone stats appear here automatically when orders arrive.', tcCard).style.color = 'var(--muted)';
  } else {
    customers.slice(0, 5).forEach(c => {
      const r = el('div', null, tcCard, 'ord-item');
      r.style.flexWrap = 'nowrap';
      const info = el('div', null, r, 'ord-item-info');
      info.style.flex = '1 1 auto';
      info.style.minWidth = '0';
      el('strong', c.name, info);
      el('div', `${c.phone} • ${c.orders_count} order${c.orders_count === 1 ? '' : 's'} • ${c.pages_count} pg`, info).style.color = 'var(--muted)';
      el('strong', rs(c.total_spent), r);
    });
  }

  // Quick QR share card
  const qCard = el('section', null, v);
  const qrRow = el('div', null, qCard, 'row');
  const ql = el('div', null, qrRow);
  el('h2', 'Your unique shop QR link', ql).style.margin = '0 0 4px';
  el('small', D.shopUrl + ' — customers who scan this send files ONLY to your shop.', ql);
  const qrBtns = el('div', null, qrRow, 'row');
  qrBtns.style.marginTop = '0';
  btn('View & Print QR', qrBtns, () => { tab = 'QR'; render(); }, 'pri');
  btn('Copy Link', qrBtns, async () => {
    try { await navigator.clipboard.writeText(D.shopUrl); okMsg = 'Shop link copied!'; render(); } catch {}
  }, 'btn-outline-green');
}

function renderOrdersTab(v) {
  const top = el('section', null, v);
  const s = el('input', null, top);
  s.placeholder = 'Name, phone, order # or UTR';s.setAttribute('aria-label',s.placeholder);
  s.value = q;
  s.style.marginTop = '0';

  const istDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const todayStr = istDay(Date.now());
  const todayStartMs = Date.parse(todayStr + 'T00:00:00+05:30');
  const rangeDefs = [
    ['today', 'Today'],
    ['review','UPI review'],
    ['yesterday', 'Yesterday'],
    ['3d', 'Last 3 Days'],
    ['7d', '1 Week'],
    ['30d', '1 Month'],
    ['all', 'All Time']
  ];
  const inRange = (o, key) => {
    const t = Date.parse(o.at);
    if (!Number.isFinite(t)) return false;
    if(key==='review')return o.review;
    if (key === 'all') return true;
    if (key === 'today') return istDay(t) === todayStr;
    if (key === 'yesterday') return t >= todayStartMs - 86400000 && t < todayStartMs;
    const days = key === '3d' ? 3 : key === '7d' ? 7 : 30;
    return t >= todayStartMs - (days - 1) * 86400000;
  };
  const safePdfText = str => String(str || '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  const downloadOrdersPdf = async (key, label) => {
    if (!window.PDFLib) { toast('PDF library unavailable. Reload page.'); return; }
    const filtered=[],seen=new Set(),term=q;
    repBtn.disabled=true;
    try{
      for(let n=0;n<=10000;n++){
        const result=await api('/saas/dashboard?'+new URLSearchParams({only:'orders',kind:'orders',page:n,period:key,term}));
        for(const row of result.orders)if(!seen.has(row.no)){seen.add(row.no);filtered.push(row)}
        if(!result.more)break;
        if(n===10000)throw Error('Select a shorter date range.');
      }
    }catch(e){toast(e.message);return}finally{repBtn.disabled=false}
    filtered.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const W = 595, H = 842, M = 36;
    let pg = pdf.addPage([W, H]);
    let y = H - 40;
    const drawText = (txt, x, yy, size = 9, f = font, color = rgb(0.11, 0.11, 0.11)) => {
      pg.drawText(safePdfText(txt), { x, y: yy, size, font: f, color });
    };
    const drawHeader = () => {
      pg.drawRectangle({ x: 0, y: H - 68, width: W, height: 68, color: rgb(0.15, 0.5, 0.09) });
      drawText(`${D.shop?.name || 'Printman Shop'} - Orders Report (${label})`, M, H - 30, 14, bold, rgb(1, 1, 1));
      drawText(`Generated: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`, M, H - 50, 8.5, font, rgb(0.92, 0.98, 0.9));
      y = H - 90;
    };
    drawHeader();
    const live = filtered.filter(o => o.status !== 'Cancelled');
    const paidSum = live.filter(o => o.paid).reduce((a, o) => a + Number(o.total || 0), 0);
    const unpaidSum = live.filter(o => !o.paid).reduce((a, o) => a + Number(o.total || 0), 0);
    const totalSum = live.reduce((a, o) => a + Number(o.total || 0), 0);
    const pagesSum = live.reduce((a, o) => a + (o.items || []).reduce((p, i) => p + Number(i.pages || 0) * Number(i.copies || 1), 0), 0);
    pg.drawRectangle({ x: M, y: y - 34, width: W - M * 2, height: 42, color: rgb(0.94, 0.97, 0.93) });
    drawText(`Orders: ${filtered.length}   |   Pages: ${pagesSum}   |   Total: Rs.${totalSum.toFixed(2)}   |   Paid: Rs.${paidSum.toFixed(2)}   |   Unpaid: Rs.${unpaidSum.toFixed(2)}`, M + 10, y - 16, 9, bold, rgb(0.12, 0.35, 0.08));
    y -= 52;
    const cols = [['#', M], ['Date', M + 36], ['Customer', M + 118], ['Phone', M + 228], ['Method', M + 305], ['Status', M + 372], ['Payment', M + 435], ['Amount', M + 505]];
    const drawTableHead = () => {
      cols.forEach(([h, x]) => drawText(h, x, y, 8.5, bold, rgb(0.35, 0.37, 0.41)));
      y -= 6;
      pg.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: rgb(0.8, 0.82, 0.85) });
      y -= 13;
    };
    drawTableHead();
    if (!filtered.length) {
      drawText('No orders found in this date range.', M, y, 10, font, rgb(0.4, 0.4, 0.4));
    } else {
      filtered.forEach(o => {
        if (y < 48) { pg = pdf.addPage([W, H]); drawHeader(); drawTableHead(); }
        drawText(String(o.no), cols[0][1], y, 8.5);
        drawText(new Date(o.at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }), cols[1][1], y, 8.5);
        drawText(String(o.name || '-').slice(0, 18), cols[2][1], y, 8.5);
        drawText(String(o.phone || '-').slice(0, 12), cols[3][1], y, 8.5);
        drawText(paymentName(o.payment_method).slice(0, 10), cols[4][1], y, 8.5);
        drawText(String(o.status || '-').slice(0, 10), cols[5][1], y, 8.5);
        drawText(o.paid ? 'PAID' : (o.utr ? 'REVIEW' : 'UNPAID'), cols[6][1], y, 8.5, bold, o.paid ? rgb(0.15, 0.5, 0.09) : rgb(0.75, 0.16, 0.24));
        drawText('Rs.' + Number(o.total || 0).toFixed(2), cols[7][1], y, 8.5, bold);
        y -= 16;
      });
    }
    const bytes = await pdf.save();
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${D.shop?.slug || 'printman'}-orders-${key}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    toast(`Downloaded ${label} PDF report (${filtered.length} orders)`);
  };

  // Compact Filter dropdown & Report PDF button row
  const ctrlRow = el('div', null, top, 'row');
  ctrlRow.style.cssText = 'gap:8px;margin-top:10px;justify-content:flex-start;flex-wrap:nowrap';
  const selLabel = (rangeDefs.find(x => x[0] === orderRange) || rangeDefs[0])[1];

  const filterSel = el('select', null, ctrlRow);
  filterSel.setAttribute('aria-label', 'Filter orders by date');
  filterSel.style.cssText = 'flex:1;min-width:0;font:inherit;font-size:0.86rem;font-weight:700;padding:9px 12px;border-radius:12px;border:1.5px solid var(--green-border);background:var(--green-soft);color:var(--green);cursor:pointer';
  rangeDefs.forEach(([key, label]) => filterSel.add(new Option('Filter: ' + label, key)));
  filterSel.value = orderRange;
  filterSel.onchange = () => { orderRange=filterSel.value;page=0;
    filterSel.disabled=true;list.setAttribute('aria-busy','true');
    loadDashboard().catch(e=>toast(e.message)).finally(()=>{filterSel.disabled=false;list.removeAttribute('aria-busy')}); };

  const repBtn = btn('Generate Report', ctrlRow, () => {
    const dlg = el('dialog', null, document.body, 'pm-menu');
    dlg.setAttribute('aria-label', 'Generate PDF Report');
    el('strong', 'Download Orders PDF Report', dlg).style.cssText = 'display:block;padding:8px 12px;font-size:0.95rem';
    btn(`${selLabel} Report (PDF)`, dlg, () => { dlg.close(); downloadOrdersPdf(orderRange, selLabel); }, 'pri').style.cssText = 'width:100%;margin-top:6px';
    if (orderRange !== '30d') {
      btn('Last 1 Month Report (PDF)', dlg, () => { dlg.close(); downloadOrdersPdf('30d', 'Last 1 Month'); }, 'btn-outline-green').style.cssText = 'width:100%;margin-top:6px';
    }
    btn('Cancel', dlg, () => dlg.close(), 'pill-ghost').style.cssText = 'width:100%;margin-top:8px';
    dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
    dlg.onclose = () => dlg.remove();
    dlg.showModal();
  }, 'pri');
  repBtn.style.cssText = 'padding:9px 14px;font-size:0.84rem;white-space:nowrap;flex-shrink:0';

  const note = el('small', 'Documents auto-delete after 15 minutes (or when Delivered/Cancelled). Customer name & phone remain saved for repeat-customer analytics.', top);
  note.style.display = 'block'; note.style.marginTop = '8px';

  const list = el('div', null, v);
  const drawList = () => {
    const existing=new Map([...list.querySelectorAll('[data-order]')].map(c=>[c.dataset.order,c]));
    const next=[];
    const closed = o => ['Delivered', 'Cancelled'].includes(o.status) && (o.paid || o.status === 'Cancelled') ? 1 : 0;
    const rows = (D.orders || [])
      .filter(o => inRange(o, orderRange))
      .filter(o => (o.name + ' ' + o.phone + ' #' + o.no+' '+(o.utr||'')).toLowerCase().includes(q.trim().toLowerCase()))
      .sort((a, b) => closed(a) - closed(b));
    if (!rows.length) {
      list.replaceChildren();el('section', q ? 'No order matches your search in this range.' : `No orders for ${selLabel}. Choose another date filter above to view older orders.`, list);
      return;
    }
    rows.slice(0, 100).forEach(o => {
      const done = ['Delivered', 'Cancelled'].includes(o.status);
      const waiting=['preparing','queued'].includes(o.auto_state);
      const uncertain=o.auto_state==='sending'&&Date.now()-Date.parse(o.auto_at)>=300000;
      const busy=waiting||o.auto_state==='sending'&&!uncertain;
      const sig=JSON.stringify([o,D.device?.enabled,uncertain,done||o.manual?[]:o.items?.map(i=>Date.now()>=(i.uploadedAt||Date.parse(o.at))+900000)]);
      const cached=existing.get(String(o.no));
      if(cached?.dataset.signature===sig){next.push(cached);return}
      const c=el('div',null,null,'ord-card');next.push(c);
      c.dataset.order=o.no;c.dataset.signature=sig;
      if(o.review)c.classList.add('pm-review');
      const hd = el('div', null, c, 'ord-head');
      const left = el('div', null, hd);
      el('div', `#${o.no} • ${o.name}${o.manual?' · Counter':''}`, left, 'ord-cust');
      el('div', `${o.phone} • ${new Date(o.at).toLocaleString('en-IN')}`, left, 'ord-phone');
      const right = el('div', null, hd);
      right.style.textAlign = 'right';
      const payAmt = o.pay_amount && Number(o.pay_amount) !== Number(o.total) ? ` (UPI ₹${Number(o.pay_amount).toFixed(2)})` : '';
      el('div', rs(o.total) + payAmt, right, 'big').style.fontSize = '1.2rem';
      const methodLabel=paymentName(o.payment_method)+' • ';
      const payCls = o.paid ? 'paid' : o.utr ? 'utr' : 'unpaid';
      const payTxt = methodLabel + (o.paid ? 'Payment received' : o.utr ? `Submitted UTR: ${o.utr}` : 'Not paid');
      el('span', o.review?methodLabel+(o.payment_method==='upi'?'Needs review':'Awaiting gateway'):payTxt, right, 'badge ' + payCls);
      if(o.auto_state&&!done){
        const copy={queued:'Waiting for computer',preparing:'Preparing documents',sending:'Sending to printer',
          submitted:'Sent to printer · Check output before marking Ready',review:'Check output and finish manually'};
        const expired=waiting&&Date.now()>=Date.parse(o.files_until);
        el('div','AutoPrint · '+(expired?'Upload expired · Contact customer':uncertain?'Check printer before retrying':copy[o.auto_state]),c,'pm-reference');
        if(waiting&&D.role==='owner')btn('Switch to manual',c,()=>act(()=>api('/saas/printer',{action:'manual',no:o.no}),'Manual printing selected.'));
      }
      if(o.review)el('div','UTR  '+o.utr,c,'pm-reference');

      (o.items || []).forEach(i => {
        const ir = el('div', null, c, 'ord-item');
        if(o.manual){el('div',i.name+' · '+i.copies+' × '+rs(i.rate)+' = '+rs(i.amount),ir,'ord-item-info');return}
        const rangeTxt = i.totalPages && (i.pageFrom > 1 || i.pageTo < i.totalPages) ? ` (pages ${i.pageFrom}–${i.pageTo} of ${i.totalPages})` : '';
        const sizeTxt = i.size ? ` • ${i.size}` : '';
        el('div', `${i.name} — ${i.pages} pg${rangeTxt} × ${i.copies}${sizeTxt} • ${i.color ? 'COLOUR' : 'B & W'} • ${i.duplex ? 'BOTH SIDES' : 'ONE SIDE'} • ${i.land ? 'Landscape' : 'Portrait'}${i.bind && i.bind !== 'none' ? ' • ' + i.bind : ''}`, ir, 'ord-item-info');
        if(i.layout)el('small','A4 · Choose Actual size (100%). AutoPrint may shrink the sheet.',ir);
        if(Date.now()>=(i.uploadedAt||Date.parse(o.at))+900000)el('small','File expired',ir);
        else if (!done&&!busy&&!(D.device?.enabled&&!o.paid&&o.status==='New')&&!(['razorpay','cashfree'].includes(o.payment_method)&&!o.paid)) {
          const actions = el('div', null, ir);
          actions.style.display = 'flex'; actions.style.gap = '6px';
          const pBtn = btn('Direct Print', actions, async () => {
            if(o.auto_state&&!confirm('Check the printer first. Print this file manually?'))return;
            pBtn.disabled = true; pBtn.textContent = 'Preparing…';
            try { await directPrint(o.no, i, false); }
            catch (x) { msg = x.message; render(); }
            pBtn.disabled = false; pBtn.textContent = 'Direct Print';
          }, 'pri');
          btn('Open PDF', actions, async () => {
            try { await directPrint(o.no, i, true); }
            catch (x) { msg = x.message; render(); }
          }, 'btn-outline-green');
        }
      });

      const foot = el('div', null, c, 'row');
      el('small',o.status,foot,'pm-stage');
      const btns = el('div', null, foot);
      btns.style.display = 'flex'; btns.style.gap = '6px'; btns.style.flexWrap = 'wrap';
      if(done&&o.paid){
        btn('Receipt',btns,()=>showReceipt(o.no),'pri');
        return;
      }
      if(o.status==='Cancelled')return;
      if(busy){if(o.paid)btn('Receipt',btns,()=>showReceipt(o.no));return}
      const online=['razorpay','cashfree'].includes(o.payment_method);
      if(!done&&(!online||o.paid)&&!(D.device?.enabled&&!o.paid&&o.status==='New')){
        for(const st of ['Printing','Ready']){
          if(st===o.status||o.status==='Ready')continue;
          btn(st,btns,()=>optimistic(o,st));
        }
      }
      if(o.paid){
        btn('Complete',btns,()=>{
          if(confirm('Complete order #'+o.no+' and remove print files?'))
            act(()=>api('/saas/order/'+o.no,{status:'Delivered'}),'Order completed.');
        },'pri');
        btn('Receipt',btns,()=>showReceipt(o.no));
      }else{
        if(D.role==='owner'){
          if(online&&o.checkout_started){
            const verify=btn('Check payment',btns,async()=>{
              verify.disabled=true;
              try{const {state}=await api('/saas/reconcile/'+o.no,{});toast('Gateway status · '+state);await loadDashboard()}
              catch(e){toast(e.message)}finally{verify.disabled=false}
            },'pri');
          }else btn(o.review?'Review UPI':'Receive payment',btns,()=>collect(o),'pri');
        }
        if(!done&&!(online&&o.checkout_started))btn('Cancel',btns,()=>{
          if(confirm('Cancel order #'+o.no+'?'))act(()=>api('/saas/order/'+o.no,{status:'Cancelled'}),'Order cancelled.');
        });
      }
    });
    const keep=new Set(next);
    for(const child of [...list.children])if(!keep.has(child))child.remove();
    next.forEach((card,i)=>{if(list.children[i]!==card)list.insertBefore(card,list.children[i]||null)});
  };
  refreshRows=()=>{if(!list.isConnected)return false;drawList();return true};
  searchPage(s,v=>q=v);
  drawList();
}

function renderCustomersTab(v) {
  const sCard = el('section', null, v);
  el('h2', 'Repeat Customers CRM', sCard);
  el('p', 'Names, phone numbers and print counts are saved here for repeat-customer analysis. Customer documents are never stored permanently.', sCard).style.color = 'var(--muted)';
  const search = el('input', null, sCard);
  search.placeholder = 'Search customer name or mobile number';
  search.value = custQ;

  const tCard = el('section', null, v);
  const wrap = el('div', null, tCard, 'crm-wrap');
  const drawTable = () => {
    wrap.textContent = '';
    const rows = (D.customers || []).filter(c => (c.name + ' ' + c.phone).toLowerCase().includes(custQ.toLowerCase()));
    if (!rows.length) {
      el('p', 'No customers found yet.', wrap).style.color = 'var(--muted)';
      return;
    }
    const tbl = el('table', null, wrap, 'crm-table');
    const thead = el('thead', null, tbl);
    const hr = el('tr', null, thead);
    ['Customer', 'Phone', 'Orders', 'Pages', 'Total Spend', 'Last Visit'].forEach(h => el('th', h, hr));
    const tb = el('tbody', null, tbl);
    rows.forEach(c => {
      const tr = el('tr', null, tb);
      const tdName = el('td', null, tr);
      el('strong', c.name + ' ', tdName);
      if (c.orders_count >= 2) el('span', 'Repeat', tdName, 'badge repeat');
      el('td', c.phone, tr);
      el('td', String(c.orders_count), tr);
      el('td', String(c.pages_count), tr);
      el('td', rs(c.total_spent), tr).style.fontWeight = '700';
      el('td', new Date(c.last_order_at).toLocaleDateString('en-IN'), tr);
    });
  };
  searchPage(search,v=>custQ=v);
  drawTable();
}

function renderQRTab(v) {
  const s = D.shop;
  const grid = el('div', null, v, 'saas-bento-row');

  const standeeWrap = el('section', null, grid);
  const standee = el('div', null, standeeWrap, 'qr-standee');
  standee.id = 'qrPrintArea';
  const qLogo = el('img', null, standee, 'pm-logo');
  qLogo.src = '/logo.png';
  qLogo.alt = 'Printman';
  qLogo.style.cssText = 'height:38px;margin:0 auto 10px;display:block';
  el('h3', s.name || 'Print Store', standee);
  el('p', 'Scan to upload PDF or photos & print directly', standee);
  const im = el('img', null, standee);
  im.src = D.qr; im.alt = 'Shop QR Code';
  if (s.address) {
    const ad = el('small', [s.address,s.city,s.pincode].filter(Boolean).join(', '), standee);
    ad.style.cssText = 'display:block;margin-top:12px';
  }

  const info = el('section', null, grid);
  el('h2', 'Your isolated shop link', info);
  el('p', 'Every shop on Printman gets its own private QR code and link. Customers who scan this QR send documents ONLY to your dashboard — completely separated from all other shops.', info).style.color = 'var(--muted)';
  const acts = el('div', null, info, 'form-grid');
  acts.style.marginTop = '14px';
  btn('Print Shop QR Standee', acts, () => window.print(), 'pri');
  const waBtn = btn('Share QR on WhatsApp', acts, async () => {
    const addr = [s.address, s.city, s.pincode].filter(Boolean).join(', ');
    const text = `Send your PDF or photos directly to *${s.name || 'Print Store'}*!\n${addr ? 'Pickup: ' + addr + '\n' : ''}Upload here: ${D.shopUrl}`;
    try {
      const blob = await (await fetch(D.qr)).blob();
      const file = new File([blob], `${s.slug || 'printman'}-qr.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: s.name || 'Printman QR', text, files: [file] });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }, 'btn-outline-green');
  waBtn.style.background = '#25D366';
  waBtn.style.color = '#fff';
  waBtn.style.borderColor = '#25D366';
  btn('Download QR PNG', acts, () => {
    const a = document.createElement('a');
    a.href = D.qr;
    a.download = `${s.slug || 'printman'}-qr.png`;
    a.click();
  }, 'btn-outline-green');
  btn('Copy Customer Link', acts, async () => {
    try { await navigator.clipboard.writeText(D.shopUrl); okMsg = 'Shop link copied!'; render(); } catch {}
  }, '');
  const open = el('a', 'Open Customer Page ↗', acts, 'btn');
  open.href = D.shopUrl; open.target = '_blank';
}

function printerPanel(parent){
  if(D.role!=='owner')return;
  const card=el('section',null,parent);
  function drawDevice(){
    card.replaceChildren();
    const d=D.device||{},online=Date.now()-Date.parse(d.seen)<65000;
    el('h2','Printman Connect',card);
    const link=el('a','Download for Mac or Windows →',card,'pm-download-link');
    link.href='/downloads.html';link.target='_blank';link.rel='noopener';
    el('span',d.paired?(d.name+' · '+(online?(d.ready?'Online':'Check printer'):'Offline')):'No computer paired',card,'badge '+(online&&d.ready?'paid':'utr'));
    el('p',d.enabled?'AutoPrint on · New paid orders go to this computer.':'AutoPrint off · Print new orders manually.',card);
    el('small','Pair one shop computer. Select your printers there, refresh here, then enable AutoPrint. Paused jobs remain queued until expiry.',card);
    const actions=el('div',null,card,'pm-actions');
    function action(label,key,style){
      btn(label,actions,async()=>{
        if(key==='remove'&&!confirm('Disconnect this computer? Jobs already sent may still print.'))return;
        if(key==='enable'&&!confirm('Start automatic printing for paid jobs, including any waiting jobs?'))return;
        actions.querySelectorAll('button').forEach(b=>b.disabled=true);
        try{
          const data=await api('/saas/printer',{action:key});
          if(!card.isConnected)return;
          D.device=data.device;drawDevice();
          if(data.code){
            const sheet=panel('Pair this shop');
            el('p','Paste this private link into Printman Connect on the shop computer within 5 minutes. It replaces any previous pairing.',sheet);
            const input=el('input',null,sheet);input.readOnly=true;input.value=location.origin+'#'+data.code;
            btn('Copy pairing link',sheet,async()=>{
              input.select();try{await navigator.clipboard.writeText(input.value);toast('Copied');sheet.close()}catch{input.focus();input.select()}
            },'pri');
          }
        }catch(e){toast(e.message)}finally{actions.querySelectorAll('button').forEach(b=>b.disabled=false)}
      },style);
    }
    action(d.paired?'Replace computer':'Pair computer','code',d.paired?'':'pri');
    if(d.paired){
      action(d.enabled?'Pause':'Enable AutoPrint',d.enabled?'pause':'enable','pri');
      action('Disconnect','remove');
    }
    action('Check connection','check');
  }
  drawDevice();
}
function renderSettingsTab(v) {
  subscriptionSettings(v);printerPanel(v);
  const s = D.shop;
  const payments=el('section',null,v);
  el('h2','Payment setup',payments);
  el('p',D.gateways?.length?'Configured for '+D.gateways.map(paymentName).join(' and ')+'. Verify a test payment before launch.':'Hosted checkout is off. Configure a provider using START-HERE.txt.',payments);
  el('p',s.upi?'Direct UPI is on. Confirm each credit in your bank before issuing a receipt.':'Add a UPI ID below to enable direct QR payments.',payments);
  el('small','Shop UUID · '+s.id,payments);
  const prof = el('section', null, v);
  el('h2', 'Shop profile & pricing', prof);
  const g = el('div', null, prof, 'form-grid two');
  const inp = {};
  const addInp = (k, label, val, type = 'text') => {
    const key=k;
    const l = el('label', label, g);
    const i = el(key==='address'?'textarea':'input', null, l);
    if(key==='address'){i.rows=3;i.maxLength=200;i.autocomplete='street-address';l.style.gridColumn='1/-1'}else i.type = type; i.value = val ?? '';
    if(key==='pincode'){i.autocomplete='postal-code';i.inputMode='numeric';i.maxLength=6}
    if(key==='city')i.autocomplete='address-level2';
    i.oninput=()=>{i.dataset.dirty='1';okMsg='';feedback.textContent='Unsaved changes'};inp[k] = i;
  };
  addInp('name', 'Store name', s.name);
  addInp('owner_name', 'Owner name', s.owner_name);
  addInp('owner_age', 'Owner age', s.owner_age || '', 'number');
  addInp('phone', 'Shop phone', s.phone);
  addInp('address', 'Shop address', s.address);
  addInp('city', 'City', s.city);
  addInp('pincode', 'Pincode', s.pincode);
  addInp('upi', 'UPI ID', s.upi);
  const svcsCur = s.services || {};
  addInp('bwS', 'A4 B&W one side (₹/page)', s.bwS, 'number');
  addInp('bwD', 'A4 B&W both sides (₹/sheet)', s.bwD, 'number');
  addInp('coS', 'A4 Colour one side (₹/page)', s.coS, 'number');
  addInp('coD', 'A4 Colour both sides (₹/sheet)', s.coD, 'number');
  addInp('a3Mult', 'A3 multiplier (vs A4 price, e.g. 2)', svcsCur.a3Mult || 2, 'number');
  addInp('a2Mult', 'A2 multiplier (vs A4 price, e.g. 4)', svcsCur.a2Mult || 4, 'number');
  addInp('a1Mult', 'A1 multiplier (vs A4 price, e.g. 8)', svcsCur.a1Mult || 8, 'number');
  addInp('staple', 'Staple per copy (₹)', s.staple, 'number');
  addInp('spiral', 'Spiral binding per copy (₹)', s.spiral, 'number');
  addInp('passportPrice', 'Passport photo price (₹/set)', svcsCur.passportPrice ?? 50, 'number');
  addInp('pvcPrice', 'PVC card price (₹/card)', svcsCur.pvcPrice ?? 60, 'number');
  addInp('budget', 'Monthly budget (₹)', s.budget, 'number');

  const feedback=el('div','',prof,'pm-feedback');feedback.setAttribute('role','status');
  const controls=[];
  async function persist(body,button){
    saving=true;++revision;
    controls.forEach(b=>b.disabled=true);
    button.setAttribute('aria-busy','true');
    try{
      const result=await api('/saas/settings',body);
      if(D?.shop?.id===s.id)Object.assign(s,result.shop);
      const title=document.querySelector('.saas-topbar-sub');
      if(title)title.textContent=s.name+' • '+(s.city||'Digital Printing');
    }finally{
      saving=false;controls.forEach(b=>b.disabled=false);
      button.removeAttribute('aria-busy');
    }
  }
  const save=btn('Save Shop Settings',prof,async()=>{
    const changed=Object.entries(inp).filter(([,i])=>i.dataset.dirty);
    if(!changed.length){feedback.textContent='No changes to save';return}
    const patch={},snapshot=new Map();
    for(const [key,i] of changed){
      snapshot.set(i,i.value);
      if(i.type==='number'&&(!i.value||Number(i.value)<0||key.endsWith('Mult')&&Number(i.value)<=0)){
        feedback.textContent='Enter a valid number.';i.focus();return;
      }
      const target=['a3Mult','a2Mult','a1Mult','passportPrice','pvcPrice'].includes(key)?(patch.services??={}):patch;
      target[key]=i.type==='number'?Number(i.value):i.value.trim();
    }
    feedback.textContent='Saving changes…';save.textContent='Saving…';
    try{
      await persist(patch,save);
      for(const [input,value] of snapshot)if(input.value===value)delete input.dataset.dirty;
      feedback.textContent=prof.querySelector('[data-dirty]')?'Saved · More changes to save':'✓ Settings saved';
      if(patch.upi!==undefined)payments.querySelectorAll('p')[1].textContent=s.upi?'Direct UPI is on. Check bank credits before confirming.':'Direct UPI is off.';
    }catch(e){feedback.textContent=e.message;toast(e.message)}
    finally{save.textContent='Save Shop Settings'}
  },'pri pm-save');
  controls.push(save);

  // Persistent Enable / Disable Services card
  const svcCard = el('section', null, v);
  el('h2', 'Shop services (on / off)', svcCard);
  el('small', 'Turn services on or off manually. Your choice stays saved until you change it.', svcCard);
  const svcs = s.services || { docs: true, passport: true, photos: true, pvc: true };
  const svcState = { docs: svcs.docs !== false, passport: svcs.passport !== false, photos: svcs.photos !== false, pvc: svcs.pvc !== false };
  [
    ['docs', 'Documents printing'],
    ['passport', 'Passport photos'],
    ['photos', 'Photos printing'],
    ['pvc', 'PVC cards']
  ].forEach(([key, label]) => {
    const row = el('div', null, svcCard, 'ord-item');
    row.style.flexWrap = 'nowrap';
    const lbl = el('strong', label, row);
    lbl.style.flex = '1';
    const paintToggle=()=>{
      tg.textContent=svcState[key]?'Enabled':'Disabled';
      tg.className=svcState[key]?'pri':'btn-outline-green';
      tg.setAttribute('aria-checked',String(svcState[key]));
    };
    const tg=btn('',row,async()=>{
      svcState[key]=!svcState[key];paintToggle();
      try{await persist({services:{[key]:svcState[key]}},tg);toast(label+' · '+tg.textContent)}
      catch(e){svcState[key]=!svcState[key];paintToggle();toast(e.message)}
    });
    controls.push(tg);tg.setAttribute('role','switch');tg.setAttribute('aria-label',label);paintToggle();
    tg.style.padding = '7px 14px';
    tg.style.fontSize = '0.82rem';
  });

  // Expenses
  const ex = el('section', null, v);
  el('h2', 'Expenses log', ex);
  const er = el('div', null, ex, 'form-grid two');
  const note = el('input', null, er); note.placeholder = 'Paper, ink, rent, electricity';
  const amt = el('input', null, er); amt.type = 'number'; amt.placeholder = 'Amount ₹';
  btn('Add Expense', ex, () => act(() => api('/saas/expense', { note: note.value, amount: Number(amt.value) }), 'Expense added.'), 'btn-outline-green').style.marginTop = '10px';
  (D.expenses || []).forEach(x => {
    const r = el('div', null, ex, 'ord-item');
    el('div', `${new Date(x.at).toLocaleDateString('en-IN')} — ${x.note}`, r, 'ord-item-info');
    el('strong', rs(x.amount), r);
    btn('Delete', r, () => act(() => api('/saas/expense/' + x.id, null, 'DELETE'), 'Expense deleted.'), 'link-remove');
  });

  const so = el('section', null, v);
  el('h2','Signed payment webhooks',so);
  for(const method of D.gateways||[])el('p',location.origin+'/api/webhooks/'+method,so);
  btn('Sign out', so, () => signOut(true), 'btn-outline-green');
}

/* ── STAGE 4: SAAS DASHBOARD SHELL ── */
function renderDashboard(root) {
  const s = D.shop;
  const shell = el('div', null, root, 'saas-shell');

  // Desktop left sidebar
  const side = el('aside', null, shell, 'saas-sidebar');
  const sb = el('div', null, side, 'saas-side-brand');
  const sLogo = el('img', null, sb, 'pm-logo');
  sLogo.src = '/logo.png';
  sLogo.alt = 'Printman';
  sLogo.style.cssText = 'height:30px;display:block;margin-bottom:6px';
  el('strong', s.name || 'Printman', sb);
  el('span', s.owner_name ? `Owner: ${s.owner_name}` : 'Printman SaaS', sb);

  const nav = el('nav', null, side, 'saas-side-nav');
  const navItems = D.role==='staff'?[['Orders','Orders',ICO.orders]]:[
    ['Dashboard', 'Dashboard', ICO.dash],
    ['Orders', 'Orders', ICO.orders],
    ['Customers', 'Customers', ICO.users],
    ['QR', 'My Shop QR', ICO.qr],
    ['Settings', 'Settings', ICO.settings]
  ];
  navItems.forEach(([key, label, icon]) => {
    const b = el('button', null, nav, 'saas-nav-btn' + (tab === key ? ' active' : ''));
    b.type = 'button';
    svg(icon, b);
    el('span', label, b);
    b.onclick = () => { changeTab(key); };
  });
  btn('Sign out', side, () => signOut(true), 'btn-outline-green').style.width = '100%';

  // Main column
  const wrap = el('div', null, shell, 'saas-main-wrap');
  const top = el('div', null, wrap, 'saas-topbar');
  const tl = el('div', null, top);
  el('h1', tab === 'QR' ? 'My Shop QR' : tab, tl, 'saas-topbar-title');
  el('div', `${s.name || 'Printman'} • ${s.city || 'Digital Printing'}`, tl, 'saas-topbar-sub');
  const topActions = el('div', null, top);
  topActions.style.cssText = 'display:flex;align-items:center;gap:6px;flex-shrink:0';
  btn('↻ Refresh', topActions, () => act(async () => {}, ''), 'pill-ghost');
  btn('Logout', topActions, () => signOut(true), 'pill-ghost');
  const content = el('div', null, wrap, 'saas-content');
  if(membership?.kind==='trial')btn('Trial · Ends 30 Dec 2026  ·  View plans →',content,()=>plansDialog(),'pm-review-link');
  if (msg) el('section', msg, content, 'err');
  if (okMsg) el('div', okMsg, content, 'saas-demo-box');

  if(['Dashboard','Orders'].includes(tab))counterTools(content);
  if(D.reviews&&['Dashboard','Orders'].includes(tab)){
    btn('UPI review · '+D.reviews+' pending  →',content,()=>{orderRange='review';changeTab('Orders')},'pm-review-link');
  }
  if (tab === 'Dashboard') renderDashTab(content);
  else if (tab === 'Orders') renderOrdersTab(content);
  else if (tab === 'Customers') renderCustomersTab(content);
  else if (tab === 'QR') renderQRTab(content);
  else if (tab === 'Settings') renderSettingsTab(content);

  if(['Customers','Orders','Settings'].includes(tab)&&(page||D.more)){
    const row=el('div',null,content,'row');
    const go=n=>{
      if(saving||mutations||document.querySelector('[data-dirty]'))return toast('Save changes first.');
      const previous=page;page=n;
      loadDashboard().catch(e=>{page=previous;toast(e.message)});
    };
    if(page)btn('Previous',row,()=>go(page-1));
    el('span','Page '+(page+1),row);
    if(D.more)btn('Next',row,()=>go(page+1));
  }
  // Mobile bottom navigation
  const bnav = el('nav', null, shell, 'saas-bottom-nav');
  navItems.forEach(([key, label, icon]) => {
    const b = el('button', null, bnav, 'saas-bnav-btn' + (tab === key ? ' active' : ''));
    b.type = 'button';
    svg(icon, b);
    el('span', key === 'QR' ? 'QR' : key === 'Dashboard' ? 'Home' : label, b);
    b.onclick = () => { changeTab(key); };
  });
}

function render() {
  const root = $('root');
  root.textContent = '';
  if (stage === 'welcome') renderWelcome(root);
  else if (stage === 'login') renderLogin(root);
  else if (stage === 'forgot') renderForgot(root);
  else if (stage === 'onboarding') renderOnboarding(root);
  else if (stage === 'dashboard' && D) renderDashboard(root);
}

function startPoll() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (!document.querySelector('dialog[open]')&&stage === 'dashboard' && ['Dashboard', 'Orders'].includes(tab) && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      if(!document.hidden&&!mutations&&!saving)loadDashboard(false,true).catch(() => {});
    }
  }, 8000);
}

// Auto-restore session if token exists
(async () => {

  try {
    const me = await api('/saas/me');
    setMembership(me.membership,true);
    if (!me.shop.onboarded) {
      D = { shop: me.shop };
      stage = 'onboarding';
      render();
    } else {
      stage = 'dashboard';
      await loadDashboard();
      startPoll();
    }
  } catch {
  
  
    stage = 'welcome';
    render();
  }
})();
