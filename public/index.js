const $ = id => document.getElementById(id);
const SHOP_SLUG = new URLSearchParams(location.search).get('shop') || '';
let S = { slug: SHOP_SLUG, shop: 'Print Store', upi: '', bwS: 3, bwD: 5, coS: 10, coD: 18, staple: 5, spiral: 40 };
let items = [], view = 'home', editIdx = 0, ctrl = null, msg = '', who = { name: '', phone: '' }, payMethod = 'counter', wasUnpaid = false, showPaidDone = false, pgDeadline = 0, sending = false, timer = null;

const el = (tag, text, parent, cls) => {
  const e = document.createElement(tag);
  if (text != null) e.textContent = translate(text);
  if (cls) e.className = cls;
  if (parent) parent.append(e);
  return e;
};
const btn = (text, parent, fn, cls) => {
  const b = el('button', text, parent, cls);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
const svgEl = (html, parent, cls) => {
  const wrap = document.createElement('span');
  if (cls) wrap.className = cls;
  wrap.innerHTML = html;
  if (parent) parent.append(wrap);
  return wrap;
};

/* Inline static SVG icons & illustrations (no external image links that break) */
const ICO = {
  back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
  share: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>`,
  addDoc: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>`,
  colorVenn: `<svg width="28" height="28" viewBox="0 0 32 32"><circle cx="16" cy="11" r="7" fill="#ffe100" fill-opacity=".88"/><circle cx="11.5" cy="19.5" r="7" fill="#00b4d8" fill-opacity=".78"/><circle cx="20.5" cy="19.5" r="7" fill="#e6007e" fill-opacity=".76"/></svg>`,
  bwVenn: `<svg width="28" height="28" viewBox="0 0 32 32"><circle cx="16" cy="11" r="7" fill="#c7cbd1" fill-opacity=".9"/><circle cx="11.5" cy="19.5" r="7" fill="#6b7280" fill-opacity=".82"/><circle cx="20.5" cy="19.5" r="7" fill="#2c3038" fill-opacity=".85"/></svg>`,
  portrait: `<svg width="26" height="26" viewBox="0 0 28 28"><rect x="6" y="3" width="16" height="22" rx="2.5" fill="#4f9cf9"/><rect x="9.5" y="7" width="9" height="14" rx="1.5" fill="#fff" fill-opacity=".9"/><circle cx="14" cy="11.5" r="2.2" fill="#2f7ae5"/><path d="M10.5 19c0-2.2 1.6-3.6 3.5-3.6s3.5 1.4 3.5 3.6" fill="#2f7ae5"/></svg>`,
  landscape: `<svg width="26" height="26" viewBox="0 0 28 28"><rect x="3" y="6" width="22" height="16" rx="2.5" fill="#4f9cf9"/><rect x="6.5" y="9" width="15" height="10" rx="1.5" fill="#fff" fill-opacity=".9"/><circle cx="12" cy="13.5" r="1.9" fill="#2f7ae5"/><path d="M9.5 18c0-1.6 1.1-2.6 2.5-2.6s2.5 1 2.5 2.6" fill="#2f7ae5"/></svg>`,
  oneSide: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="5" y="3" width="14" height="18" rx="2" fill="#fff" stroke="#268018" stroke-width="1.8"/><line x1="8" y1="8" x2="16" y2="8" stroke="#268018" stroke-width="1.7" stroke-linecap="round"/><line x1="8" y1="12" x2="16" y2="12" stroke="#9ac891" stroke-width="1.7" stroke-linecap="round"/><line x1="8" y1="16" x2="13" y2="16" stroke="#9ac891" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  bothSide: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="12" height="16" rx="2" fill="#eef7ec" stroke="#68b058" stroke-width="1.6"/><rect x="9" y="3" width="12" height="16" rx="2" fill="#fff" stroke="#268018" stroke-width="1.8"/><line x1="12" y1="8" x2="18" y2="8" stroke="#268018" stroke-width="1.7" stroke-linecap="round"/><line x1="12" y1="12" x2="18" y2="12" stroke="#9ac891" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  clock: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#855b00" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
  shield: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>`,
  bolt: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  upi: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`,
  heroPrinter: `<svg viewBox="0 0 320 155" fill="none" xmlns="http://www.w3.org/2000/svg">
    <!-- soft background glow -->
    <ellipse cx="160" cy="120" rx="115" ry="20" fill="#e9d889" fill-opacity="0.35"/>
    <!-- floating photo strip left -->
    <g transform="rotate(-14 68 96)">
      <rect x="46" y="64" width="44" height="66" rx="4" fill="#fff" stroke="#e5e7eb" stroke-width="1.5"/>
      <rect x="51" y="69" width="15" height="18" rx="1.5" fill="#d9eefc"/><circle cx="58.5" cy="75" r="3" fill="#8bb9d9"/><path d="M53.5 85c0-3 2-4.5 5-4.5s5 1.5 5 4.5" fill="#5e93b8"/>
      <rect x="70" y="69" width="15" height="18" rx="1.5" fill="#d9eefc"/><circle cx="77.5" cy="75" r="3" fill="#8bb9d9"/><path d="M72.5 85c0-3 2-4.5 5-4.5s5 1.5 5 4.5" fill="#5e93b8"/>
      <rect x="51" y="92" width="15" height="18" rx="1.5" fill="#d9eefc"/><circle cx="58.5" cy="98" r="3" fill="#8bb9d9"/><path d="M53.5 108c0-3 2-4.5 5-4.5s5 1.5 5 4.5" fill="#5e93b8"/>
      <rect x="70" y="92" width="15" height="18" rx="1.5" fill="#d9eefc"/><circle cx="77.5" cy="98" r="3" fill="#8bb9d9"/><path d="M72.5 108c0-3 2-4.5 5-4.5s5 1.5 5 4.5" fill="#5e93b8"/>
    </g>
    <!-- floating mini graph card right -->
    <g transform="rotate(10 255 98)">
      <rect x="232" y="76" width="46" height="44" rx="4" fill="#fff" stroke="#e5e7eb" stroke-width="1.5"/>
      <path d="M238 110l10-12 9 7 12-16 4 6v15h-35z" fill="#dbeafe"/>
      <path d="M238 110l10-12 9 7 12-16 4 6" stroke="#3b82f6" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <!-- printer body -->
    <rect x="82" y="0" width="156" height="70" rx="14" fill="#f3cb3b"/>
    <rect x="82" y="42" width="156" height="28" rx="10" fill="#dfc04a"/>
    <rect x="94" y="10" width="32" height="30" rx="5" fill="#caa841"/>
    <circle cx="103" cy="19" r="3" fill="#268018"/>
    <circle cx="103" cy="29" r="3" fill="#fef08a"/>
    <rect x="111" y="17" width="10" height="4" rx="2" fill="#f9fafb" opacity=".8"/>
    <rect x="111" y="27" width="10" height="4" rx="2" fill="#f9fafb" opacity=".8"/>
    <rect x="142" y="18" width="52" height="6" rx="3" fill="#b79634" opacity=".65"/>
    <!-- output slot -->
    <rect x="106" y="54" width="108" height="12" rx="6" fill="#685b2c"/>
    <!-- printed sheet -->
    <g>
      <rect x="116" y="60" width="88" height="76" rx="3" fill="#ffffff" stroke="#e5e7eb" stroke-width="1.2"/>
      <!-- pie chart -->
      <circle cx="143" cy="92" r="18" fill="#268018"/>
      <path d="M143 92 L143 74 A18 18 0 0 1 159 101 Z" fill="#f5c518"/>
      <path d="M143 92 L159 101 A18 18 0 0 1 134 108 Z" fill="#d9e8d5"/>
      <circle cx="143" cy="92" r="7" fill="#fff"/>
      <!-- text bars -->
      <rect x="169" y="76" width="26" height="5" rx="2.5" fill="#9ca3af"/>
      <rect x="169" y="86" width="22" height="4.5" rx="2.2" fill="#d1d5db"/>
      <rect x="169" y="95" width="25" height="4.5" rx="2.2" fill="#d1d5db"/>
      <rect x="169" y="104" width="18" height="4.5" rx="2.2" fill="#e5e7eb"/>
      <rect x="128" y="120" width="64" height="4.5" rx="2.2" fill="#e5e7eb"/>
    </g>
  </svg>`,
  docsArt: `<svg viewBox="0 0 120 112" fill="none" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-10 48 60)">
      <rect x="18" y="16" width="64" height="84" rx="6" fill="#eef4fb" stroke="#d5e2f0" stroke-width="1.5"/>
      <circle cx="34" cy="34" r="7" fill="#3a86a8" opacity=".75"/>
      <rect x="26" y="48" width="46" height="4" rx="2" fill="#cbd5e1"/>
      <rect x="26" y="57" width="38" height="4" rx="2" fill="#dbe3ec"/>
    </g>
    <g transform="rotate(8 72 58)">
      <rect x="44" y="14" width="64" height="86" rx="6" fill="#e6f4f1" stroke="#c8e3dc" stroke-width="1.5"/>
      <rect x="52" y="24" width="44" height="16" rx="3" fill="#2d8a8a" opacity=".7"/>
      <rect x="52" y="48" width="46" height="4" rx="2" fill="#b6d6cf"/>
    </g>
    <g>
      <rect x="30" y="18" width="64" height="84" rx="6" fill="#ffffff" stroke="#e5e7eb" stroke-width="1.6"/>
      <path d="M30 24a6 6 0 0 1 6-6h52a6 6 0 0 1 6 6v19H30V24z" fill="#6b3fa0"/>
      <text x="62" y="35" text-anchor="middle" fill="#fff" font-size="11" font-weight="700" font-family="Inter,sans-serif">PDF</text>
      <rect x="40" y="52" width="44" height="4.5" rx="2.2" fill="#d1d5db"/>
      <rect x="40" y="62" width="38" height="4" rx="2" fill="#e5e7eb"/>
      <rect x="40" y="71" width="42" height="4" rx="2" fill="#e5e7eb"/>
      <rect x="40" y="80" width="30" height="4" rx="2" fill="#f1f5f9"/>
    </g>
  </svg>`,
  passportArt: `<svg viewBox="0 0 120 104" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="8" y="24" width="30" height="36" rx="3" transform="rotate(-10 23 42)" fill="#eef2f6" stroke="#d1d5db"/>
    <circle cx="22" cy="36" r="6" fill="#9ca3af"/>
    <path d="M13 52c0-5 4-8 9-8s9 3 9 8" fill="#6b7280"/>
    <rect x="82" y="24" width="30" height="36" rx="3" transform="rotate(10 97 42)" fill="#eef2f6" stroke="#d1d5db"/>
    <circle cx="97" cy="36" r="6" fill="#9ca3af"/>
    <path d="M88 52c0-5 4-8 9-8s9 3 9 8" fill="#6b7280"/>
    <rect x="30" y="14" width="60" height="76" rx="8" fill="#f3f4f6" stroke="#d1d5db" stroke-width="1.6"/>
    <circle cx="60" cy="44" r="14" fill="#9ca3af"/>
    <path d="M40 82c0-13 9-20 20-20s20 7 20 20" fill="#6b7280"/>
  </svg>`,
  photosArt: `<svg viewBox="0 0 120 104" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="26" y="10" width="68" height="84" rx="10" fill="#f3f4f6" stroke="#d1d5db" stroke-width="1.6"/>
    <rect x="34" y="18" width="52" height="58" rx="6" fill="#d9dfe7"/>
    <circle cx="72" cy="32" r="7" fill="#fff"/>
    <path d="M34 68l16-18 12 12 10-9 14 15v8H34v-8z" fill="#6b7280"/>
    <rect x="44" y="82" width="32" height="4" rx="2" fill="#cbd5e1"/>
  </svg>`,
  pvcArt: `<svg viewBox="0 0 120 104" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="10" y="20" width="96" height="62" rx="10" transform="rotate(-6 58 51)" fill="#eef7ec" stroke="#b9d9b4" stroke-width="1.5"/>
    <rect x="12" y="22" width="96" height="62" rx="10" fill="#ffffff" stroke="#d5d9e0" stroke-width="1.8"/>
    <rect x="12" y="22" width="96" height="14" rx="10" fill="#268018"/>
    <rect x="12" y="30" width="96" height="6" fill="#268018"/>
    <rect x="22" y="44" width="22" height="28" rx="4" fill="#dbeafe" stroke="#93c5fd"/>
    <circle cx="33" cy="54" r="5" fill="#3b82f6"/>
    <path d="M25 69c0-5 3.5-8 8-8s8 3 8 8" fill="#2563eb"/>
    <rect x="52" y="46" width="44" height="5" rx="2.5" fill="#cbd5e1"/>
    <rect x="52" y="56" width="34" height="4.5" rx="2.2" fill="#e2e8f0"/>
    <rect x="52" y="65" width="40" height="4.5" rx="2.2" fill="#e2e8f0"/>
    <rect x="82" y="73" width="16" height="4" rx="2" fill="#f5c518"/>
  </svg>`
};

async function api(u, body, signal) {
  const limit=AbortSignal.timeout(u==='/verify'?45000:u.endsWith('/checkout')?30000:20000);
  signal=signal?AbortSignal.any([signal,limit]):limit;
  const r = await fetch('/api' + u, body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json',...(u==='/orders'?orderHeaders(body):{}) },
    body: JSON.stringify(body),
    signal
  } : { signal });
  const j = await r.json().catch(() => {throw Error('Unexpected server response. Retry.');});
  if (!r.ok) throw Error(j.error || 'Network problem. Try again.');
  return j;
}

function selectedPages(i) {
  if (i.pageFrom && i.pageTo && i.pageTo >= i.pageFrom) return i.pageTo - i.pageFrom + 1;
  return i.pages;
}
function sizeMult(sz) {
  const sv = S.services || {};
  if (sz === 'A3') return Number(sv.a3Mult) > 0 ? Number(sv.a3Mult) : 2;
  if (sz === 'A2') return Number(sv.a2Mult) > 0 ? Number(sv.a2Mult) : 4;
  if (sz === 'A1') return Number(sv.a1Mult) > 0 ? Number(sv.a1Mult) : 8;
  return 1;
}
function cost(i) {
  const one = i.color ? S.coS : S.bwS, two = i.color ? S.coD : S.bwD, p = selectedPages(i);
  const mult = sizeMult(i.size);
  return Math.round((((i.duplex ? Math.floor(p / 2) * two + (p % 2) * one : p * one) * mult) + (S[i.bind] || 0)) * i.copies * 100) / 100;
}
const total = () => Math.round(items.reduce((a, i) => a + cost(i), 0) * 100) / 100;
const totalPages = () => items.reduce((n, i) => n + selectedPages(i) * i.copies, 0);

async function prepare(f) {
  const c = el('canvas', null, null, 'prev');
  if(f.size>25e6)throw Error('File is over 25 MB.');
  if (f.type === 'application/pdf') {
    const pdfjsLib=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    const task=pdfjsLib.getDocument({data:await f.arrayBuffer(),isEvalSupported:false});
    task.onPassword=()=>task.destroy();
    const d=await task.promise;
    const pg=await d.getPage(1),base=pg.getViewport({scale:1}),v=pg.getViewport({scale:Math.min(.75,1400/Math.max(base.width,base.height))});
    c.width = v.width; c.height = v.height;
    await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
    await d.destroy();return { blob: f, c, thumb: c.toDataURL('image/jpeg', 0.6) };
  }
  const im = await createImageBitmap(f);
  const k = Math.min(1, 2500 / Math.max(im.width, im.height));
  c.width = im.width * k; c.height = im.height * k;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  return { blob, c, thumb: c.toDataURL('image/jpeg', 0.55) };
}

async function handleFiles(fileList) {
  if(!ready||sending||!$('load').hidden)return;
  const list = [...fileList].slice(0, Math.max(0, 10 - items.length));
  if (!list.length) return toast('Up to 10 files per order.');
  ctrl = new AbortController();
  $('load').hidden = false;
  msg = '';
  for (const [n, f] of list.entries()) {
    if (ctrl.signal.aborted) break;
    $('count').textContent = `${n + 1}/${list.length} files`;
    try {
      const {blob,c,thumb}=await Promise.race([prepare(f),new Promise((_,reject)=>{
        const stop=()=>reject(Error('File preview timed out or was cancelled.'));
        AbortSignal.any([ctrl.signal,AbortSignal.timeout(25000)]).addEventListener('abort',stop,{once:true});
      })]);
      if (blob.size > 25e6) throw Error('File is over 25 MB.');
      const u = await api('/upload-url', { shop: SHOP_SLUG || S.slug }, ctrl.signal);
      const r = await fetch(u.url, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob, signal: AbortSignal.any([ctrl.signal,AbortSignal.timeout(90000)]) });
      if (!r.ok) throw Error('Upload failed.');
      const v = await api('/verify', { id: u.id, name: f.name, shop: SHOP_SLUG || S.slug }, ctrl.signal);
      items=[...items,{ ...v, totalPages: v.pages, pageFrom: 1, pageTo: v.pages, size: 'A4', name: f.name, c, thumb, copies: 1, color: false, duplex: false, land: c.width > c.height, bind: 'none' }];
    } catch (x) {
      if (!ctrl.signal.aborted) msg = f.name + ': ' + (x.message || 'Could not read this file.');
    }
  }
  $('load').hidden = true;
  if (items.length) {
    editIdx = items.length - 1;
    view = 'edit';
  }
  draw();
}

$('pick').onchange = e => { const l = [...e.target.files]; e.target.value = ''; handleFiles(l); };
$('pickPhoto').onchange = e => { const l = [...e.target.files]; e.target.value = ''; handleFiles(l); };
const abortUpload = () => ctrl && ctrl.abort();
$('stop').onclick = abortUpload;
$('stopX').onclick = abortUpload;

function renderHome(root) {
  // Hero banner
  const hero = el('div', null, root, 'hero');
  const top = el('div', null, hero, 'hero-top');
  language(top);
  const shareB = el('button', null, top, 'icon-btn');
  shareB.type = 'button';
  shareB.setAttribute('aria-label', 'Share shop link');
  svgEl(ICO.share, shareB);
  shareB.onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: S.shop, url: location.origin+location.pathname+location.search });
      else { await navigator.clipboard.writeText(location.origin+location.pathname+location.search); msg = 'Shop link copied!'; draw(); setTimeout(() => { msg = ''; draw(); }, 2200); }
    } catch {}
  };

  svgEl(ICO.heroPrinter, hero, 'hero-art');
  el('h1', S.shop || 'Print Store', hero);
  el('p', 'Secure prints at every stage', hero);

  const pad = el('div', null, root, 'pad');
  if (msg) el('section', msg, pad, 'err enter');

  pickup(pad);
  if(items.length)btn('Resume order ('+items.length+')',pad,()=>{view='edit';draw()},'pri');
  if(!ready)btn('Retry loading shop',pad,()=>location.reload(),'pri');
  const svcs = S.services || { docs: true, passport: true, photos: true, pvc: true };

  // Documents Card
  const docOn = svcs.docs !== false;
  const doc = el('div', null, pad, 'svc-card ' + (docOn ? 'active' : 'muted') + ' enter');
  if (!docOn) el('span', 'Unavailable', doc, 'svc-badge');
  const db = el('div', null, doc, 'svc-body');
  el('h2', 'Documents', db);
  const ul = el('ul', null, db, 'svc-list');
  el('li', `Price starting at ₹${S.bwS}/page`, ul);
  el('li', 'Paper quality: 70 GSM (A4–A1)', ul);
  el('li', 'Single & double side prints', ul);
  if (docOn) btn('Upload Files', db, () => $('pick').click(), 'pri');
  else btn('Unavailable', db, () => toast('Documents printing is currently disabled by this shop.'), 'btn-outline-green');
  svgEl(ICO.docsArt, doc, 'svc-art');

  // Passport Photos Card (available by default, toggleable in Settings)
  const ppOn = svcs.passport !== false;
  const pp = el('div', null, pad, 'svc-card ' + (ppOn ? 'active' : 'muted') + ' enter');
  pp.style.animationDelay = '60ms';
  if (!ppOn) el('span', 'Unavailable', pp, 'svc-badge');
  const ppb = el('div', null, pp, 'svc-body');
  el('h2', 'Passport photos', ppb);
  const pul = el('ul', null, ppb, 'svc-list');
  el('li', 'Printed on glossy photo paper', pul);
  el('li', `Price starting at ₹${svcs.passportPrice ?? 50}/set`, pul);
  el('li', 'Paper quality 210 GSM', pul);
  if (ppOn) btn('Upload Photo', ppb, () => $('pickPhoto').click(), 'pri');
  else btn('Unavailable', ppb, () => toast('Passport photos are currently disabled by this shop.'), 'btn-outline-green');
  svgEl(ICO.passportArt, pp, 'svc-art');

  // Photos Card (available by default, toggleable in Settings)
  const phOn = svcs.photos !== false;
  const ph = el('div', null, pad, 'svc-card ' + (phOn ? 'active' : 'muted') + ' enter');
  ph.style.animationDelay = '110ms';
  if (!phOn) el('span', 'Unavailable', ph, 'svc-badge');
  const phb = el('div', null, ph, 'svc-body');
  el('h2', 'Photos', phb);
  const phul = el('ul', null, phb, 'svc-list');
  el('li', 'JPG, PNG & mobile camera photos', phul);
  el('li', 'Auto portrait / landscape fit', phul);
  el('li', 'Colour or B&W options', phul);
  if (phOn) btn('Upload Photos', phb, () => $('pickPhoto').click(), 'btn-outline-green');
  else btn('Unavailable', phb, () => toast('Photo printing is currently disabled by this shop.'), 'btn-outline-green');
  svgEl(ICO.photosArt, ph, 'svc-art');

  // PVC Cards Section (available by default, toggleable in Settings)
  const pvcOn = svcs.pvc !== false;
  const pvc = el('div', null, pad, 'svc-card ' + (pvcOn ? 'active' : 'muted') + ' enter');
  pvc.style.animationDelay = '150ms';
  if (!pvcOn) el('span', 'Unavailable', pvc, 'svc-badge');
  const pvcb = el('div', null, pvc, 'svc-body');
  el('h2', 'PVC cards', pvcb);
  const pvcul = el('ul', null, pvcb, 'svc-list');
  el('li', 'Durable plastic ID card print', pvcul);
  el('li', `Price starting at ₹${svcs.pvcPrice ?? 60}/card`, pvcul);
  el('li', 'Front or both-side glossy finish', pvcul);
  if (pvcOn) btn('Upload Card', pvcb, () => $('pick').click(), 'pri');
  else btn('Unavailable', pvcb, () => toast('PVC card printing is currently disabled by this shop.'), 'btn-outline-green');
  svgEl(ICO.pvcArt, pvc, 'svc-art');

  // Bento Trust Row
  const trust = el('div', null, pad, 'bento-trust enter');
  trust.style.animationDelay = '150ms';
  [
    [ICO.bolt, 'Quick Pickup', 'Ready at counter'],
    [ICO.shield, 'Auto-Deleted', 'Private & secure'],
    [ICO.upi, 'Easy UPI', 'Or pay in cash']
  ].forEach(([ico, t, sub]) => {
    const m = el('div', null, trust, 'bento-mini');
    svgEl(ico, m, 'emoji-ico');
    el('strong', t, m);
    el('span', sub, m);
  });


  // Google Reviews Bento Card
  const rev = el('div', null, pad, 'reviews-card enter');
  rev.style.animationDelay = '190ms';
  const rh = el('div', null, rev, 'reviews-head');
  const gb = el('div', null, rh, 'g-badge');
  const gl = el('span', 'G', gb, 'g-logo');
  gl.style.color = '#4285f4';
  const gt = el('div', null, gb);
  el('strong', 'Google Reviews', gt).style.fontSize = '0.94rem';
  el('div', 'Trusted by local customers', gt).className = 'review-meta';
  el('span', '★ 4.9 / 5', rh, 'rating-pill');

  const rt = el('div', null, rev, 'review-track');
  [
    ['Rohan M.', 'Scanned the QR, uploaded my PDF and got clean prints in 2 minutes. Super fast!'],
    ['Priya S.', 'Clear pricing before ordering and double-side B&W saved me money on notes.'],
    ['Amit K.', 'No USB drive needed anymore. Love that files are deleted after pickup.']
  ].forEach(([author, quote]) => {
    const ri = el('div', null, rt, 'review-item');
    el('div', '★★★★★', ri, 'stars');
    el('p', quote, ri);
    el('div', author, ri, 'review-author');
  });
}

function renderEdit(root, bar) {
  const top = el('div', null, root, 'topbar');
  const tl = el('div', null, top, 'topbar-left');
  const backB = el('button', null, tl, 'icon-btn');
  backB.type = 'button';
  backB.setAttribute('aria-label', 'Back');
  svgEl(ICO.back, backB);
  backB.onclick = () => { view = 'home'; draw(); };

  const addB = el('button', null, top, 'pill-outline');
  addB.type = 'button';
  svgEl(ICO.addDoc, addB);
  el('span', 'Add files', addB);
  addB.onclick = () => $('pick').click();

  const pad = el('div', null, root, 'pad');
  if (msg) el('section', msg, pad, 'err enter');

  items.forEach((i, idx) => {
    const wrap = el('div', null, pad, 'enter');
    if (items.length > 1) {
      wrap.style.marginBottom = '22px';
    }

    // Elevated preview card with top-right X remove
    const pw = el('div', null, wrap, 'preview-wrap');
    const pc = el('div', null, pw, 'preview-card');
    pc.append(i.c);
    const rx = el('button', '×', pc, 'preview-close');
    rx.type = 'button';
    rx.setAttribute('aria-label', 'Remove file');
    rx.onclick = () => {
      removeItems(i);
    };
    el('div', i.name, wrap, 'file-chip-name');

    // Copies card with green stepper
    const maxP = i.totalPages || i.pages;
    const selP = selectedPages(i);
    const cc = el('section', null, wrap, 'copies-card');
    const cl = el('div', null, cc);
    el('div', 'Number of copies', cl, 'copies-title');
    el('small', `File ${idx + 1} (${selP}${maxP > 1 && selP !== maxP ? ' of ' + maxP : ''} ${selP === 1 ? 'page' : 'pages'})`, cl);
    const st = el('div', null, cc, 'stepper');
    const mB = btn('−', st, () => { if (i.copies > 1) { i.copies--; draw(); } });
    mB.disabled = i.copies < 2;
    el('span', String(i.copies), st);
    const pB = btn('+', st, () => { if (i.copies < 100) { i.copies++; draw(); } });
    pB.disabled = i.copies > 99;

    // PDF Page Range selector (for multi-page PDFs)
    if (maxP > 1) {
      const pr = el('section', null, wrap);
      el('div', 'Pages to print', pr, 'opt-label');
      const isCustom = (i.pageFrom || 1) > 1 || (i.pageTo || maxP) < maxP;
      const prTiles = el('div', null, pr, 'tiles');
      const allB = btn(`All pages (1–${maxP})`, prTiles, () => { i.pageFrom = 1; i.pageTo = maxP; draw(); }, 'tile compact' + (!isCustom ? ' on' : ''));
      const cusB = btn('Custom range', prTiles, () => {
        if (!isCustom) { i.pageFrom = 1; i.pageTo = Math.min(maxP, maxP); }
        const fromInp = pr.querySelector('.pg-from');
        if (fromInp) fromInp.focus();
      }, 'tile compact' + (isCustom ? ' on' : ''));
      allB.type = 'button'; cusB.type = 'button';

      const rng = el('div', null, pr, 'form-grid two');
      rng.style.marginTop = '10px';
      const lf = el('label', 'From page', rng);
      const nf = el('input', null, lf);
      nf.className = 'pg-from'; nf.type = 'number'; nf.min = 1; nf.max = maxP; nf.value = i.pageFrom || 1;
      const lt = el('label', 'To page', rng);
      const nt = el('input', null, lt);
      nt.type = 'number'; nt.min = 1; nt.max = maxP; nt.value = i.pageTo || maxP;
      const applyRange = () => {
        let f = Math.max(1, Math.min(maxP, Math.floor(Number(nf.value) || 1)));
        let t = Math.max(f, Math.min(maxP, Math.floor(Number(nt.value) || maxP)));
        i.pageFrom = f; i.pageTo = t;
        draw();
      };
      nf.onchange = applyRange;
      nt.onchange = applyRange;
      el('small', `Selected: pages ${i.pageFrom || 1} to ${i.pageTo || maxP} (${selP} ${selP === 1 ? 'page' : 'pages'} will be sent to the shop)`, pr).style.cssText = 'display:block;margin-top:8px;color:var(--green);font-weight:600';
    }

    // Options card with icon tiles
    const oc = el('section', null, wrap);

    el('div', 'Choose print color', oc, 'opt-label');
    const ct = el('div', null, oc, 'tiles');
    [
      [true, ICO.colorVenn, 'Coloured', `₹${S.coS}/page`],
      [false, ICO.bwVenn, 'B & W', `₹${S.bwS}/page`]
    ].forEach(([val, ico, label, sub]) => {
      const b = el('button', null, ct, 'tile' + (i.color === val ? ' on' : ''));
      b.type = 'button';
      svgEl(ico, b, 'tile-ico');
      const tx = el('span', null, b, 'tile-text');
      el('b', label, tx);
      el('small', sub, tx);
      b.onclick = () => { i.color = val; draw(); };
    });

    el('div', 'Choose print orientation', oc, 'opt-label spaced');
    const ot = el('div', null, oc, 'tiles');
    [
      [false, ICO.portrait, 'Portrait', '8.3 × 11.7 in'],
      [true, ICO.landscape, 'Landscape', '11.7 × 8.3 in']
    ].forEach(([val, ico, label, sub]) => {
      const b = el('button', null, ot, 'tile' + (i.land === val ? ' on' : ''));
      b.type = 'button';
      svgEl(ico, b, 'tile-ico');
      const tx = el('span', null, b, 'tile-text');
      el('b', label, tx);
      el('small', sub, tx);
      b.onclick = () => { i.land = val; draw(); };
    });

    el('div', 'Choose print sides', oc, 'opt-label spaced');
    const dt = el('div', null, oc, 'tiles');
    [
      [false, ICO.oneSide, 'One side', `₹${i.color ? S.coS : S.bwS}/page`],
      [true, ICO.bothSide, 'Both sides', `₹${i.color ? S.coD : S.bwD}/sheet`]
    ].forEach(([val, ico, label, sub]) => {
      const b = el('button', null, dt, 'tile' + (i.duplex === val ? ' on' : ''));
      b.type = 'button';
      svgEl(ico, b, 'tile-ico');
      const tx = el('span', null, b, 'tile-text');
      el('b', label, tx);
      el('small', sub, tx);
      b.onclick = () => { i.duplex = val; draw(); };
    });

    el('div', 'Choose paper size', oc, 'opt-label spaced');
    const stSize = el('div', null, oc, 'tiles');
    [
      ['A4', 'A4 (Standard)', `8.3 × 11.7 in · 1×`],
      ['A3', 'A3 (Large)', `11.7 × 16.5 in · ${sizeMult('A3')}×`],
      ['A2', 'A2 (Poster)', `16.5 × 23.4 in · ${sizeMult('A2')}×`],
      ['A1', 'A1 (Banner)', `23.4 × 33.1 in · ${sizeMult('A1')}×`]
    ].forEach(([val, label, sub]) => {
      const b = el('button', null, stSize, 'tile compact' + ((i.size || 'A4') === val ? ' on' : ''));
      b.type = 'button';
      const tx = el('span', null, b, 'tile-text');
      el('b', label, tx);
      el('small', sub, tx);
      b.onclick = () => { i.size = val; draw(); };
    });

    el('div', 'Binding (per copy)', oc, 'opt-label spaced');
    const bt = el('div', null, oc, 'tiles three');
    [
      ['none', 'None', '₹0'],
      ['staple', 'Staple', `₹${S.staple}`],
      ['spiral', 'Spiral', `₹${S.spiral}`]
    ].forEach(([val, label, sub]) => {
      const b = el('button', null, bt, 'tile compact' + (i.bind === val ? ' on' : ''));
      b.type = 'button';
      const tx = el('span', null, b, 'tile-text');
      el('b', label, tx);
      el('small', sub, tx);
      b.onclick = () => { i.bind = val; draw(); };
    });
  });

  // Sticky Bottom Bar
  bar.hidden = false;
  const sum = el('div', null, bar, 'bar-sum');
  el('small', `Total ${totalPages()} ${totalPages() === 1 ? 'page' : 'pages'}`, sum);
  el('div', '₹' + total(), sum, 'big');
  btn('Go to checkout ▸', bar, () => { view = 'pay'; msg = ''; window.scrollTo(0, 0); draw(); }, 'pri bar-cta');
}

function renderCheckout(root, bar) {
  const top = el('div', null, root, 'topbar');
  const tl = el('div', null, top, 'topbar-left');
  const backB = el('button', null, tl, 'icon-btn');
  backB.type = 'button';
  backB.setAttribute('aria-label', 'Back');
  svgEl(ICO.back, backB);
  backB.onclick = () => { view = 'edit'; draw(); };
  el('h1', 'Checkout', tl, 'topbar-title');

  btn('Clear cart', top, () => { removeItems(); }, 'pill-ghost');

  const pad = el('div', null, root, 'pad');
  if (msg) el('section', msg, pad, 'err enter');

  // Order summary card
  const s = el('section', null, pad, 'enter');
  const bn = el('div', null, s, 'co-banner');
  svgEl(ICO.clock, bn, 'co-icon');
  const bt = el('div', null, bn);
  el('h2', 'Ready at counter', bt).style.margin = '0';
  el('small', `${totalPages()} ${totalPages() === 1 ? 'page' : 'pages'} • ${items.length} ${items.length === 1 ? 'file' : 'files'}`, bt);
  el('div', 'Files are encrypted in transit and automatically deleted after 15 minutes or once delivered.', s, 'co-note');

  items.forEach((i, idx) => {
    const row = el('div', null, s, 'co-item');
    const th = el('div', null, row, 'co-thumb');
    if (i.thumb) {
      const im = el('img', null, th);
      im.src = i.thumb;
      im.alt = '';
    }
    const info = el('div', null, row, 'co-info');
    el('div', i.name, info, 'co-name');
    const bindTxt = i.bind !== 'none' ? `, ${i.bind}` : '';
    const selP = selectedPages(i), maxP = i.totalPages || i.pages;
    const rangeTxt = maxP > 1 && selP !== maxP ? ` (pg ${i.pageFrom}–${i.pageTo} of ${maxP})` : '';
    const sizeTxt = i.size && i.size !== 'A4' ? `, ${i.size}` : '';
    el('div', `${selP} pg${rangeTxt} × ${i.copies}${sizeTxt}, ${i.color ? 'Coloured' : 'B & W'}, ${i.land ? 'Landscape' : 'Portrait'}, ${i.duplex ? 'Both sides' : 'One side'}${bindTxt}`, info, 'co-meta');
    btn('Remove', info, () => {
      removeItems(i);
    }, 'link-remove');

    const right = el('div', null, row, 'co-right');
    btn('Edit', right, () => { editIdx = idx; view = 'edit'; window.scrollTo(0, 0); draw(); }, 'btn-edit');
    el('div', '₹' + cost(i), right, 'co-price');
  });

  pickup(s);
  // Customer details card
  const d = el('section', null, pad, 'enter');
  d.style.animationDelay = '60ms';
  el('h2', 'Your details', d);
  for (const [k, label, ph, mode] of [
    ['name', 'Full name', 'Enter your name', 'text'],
    ['phone', 'Mobile number', '10-digit mobile number', 'numeric']
  ]) {
    const lbl = el('label', label, d);
    const n = el('input', null, lbl);
    n.placeholder = ph;
    n.autocomplete=k==='phone'?'tel-national':'name';n.inputMode = mode;
    n.value = who[k];
    n.maxLength = k === 'phone' ? 10 : 60;
    n.oninput = () => { if(k==='phone')n.value=n.value.replace(/\D/g,'');who[k] = n.value; };
  }

  // Payment method selector card
  const pm = el('section', null, pad, 'enter');
  pm.style.animationDelay = '110ms';
  el('h2', 'Choose payment method', pm);
  const pTiles = el('div', null, pm, 'tiles');
  const methods = [];
  if(S.upi)methods.push(['upi',ICO.upi,'UPI Online','GPay, PhonePe, Paytm']);
  if(S.razorpay)methods.push(['razorpay',ICO.upi,'Razorpay','UPI, cards & more']);
  if(S.cashfree)methods.unshift(['cashfree',ICO.upi,'Cashfree','UPI, cards & more']);
  methods.push(['counter', ICO.clock, 'Pay at Counter', 'Cash / QR on pickup']);
  methods.forEach(([val, ico, label, sub]) => {
    const b = el('button', null, pTiles, 'tile' + (payMethod === val ? ' on' : ''));
    b.type = 'button';
    svgEl(ico, b, 'tile-ico');
    const tx = el('span', null, b, 'tile-text');
    el('b', label, tx);
    el('small', sub, tx);
    b.onclick = () => { payMethod = val; draw(); };
  });
  if(payMethod!=='counter')el('small','Choose an available UPI app such as Google Pay, PhonePe or Paytm in secure checkout.',pm);
  // Fixed checkout bottom bar
  bar.hidden = false;
  const meta = el('div', null, bar, 'bar-checkout-meta');
  el('small', 'Pay using', meta);
  el('b', payMethod==='counter'?'Pay at Counter':paymentName(payMethod), meta);

  const place = el('button', null, bar, 'pri bar-place');
  place.type = 'button';
  place.disabled = sending;
  const pl = el('span', null, place, 'bar-place-left');
  el('strong', '₹' + total(), pl);
  el('span', 'TOTAL', pl);
  el('span', sending ? 'Placing…' : (payMethod !== 'counter' ? 'Proceed to Pay ▸' : 'Place Order ▸'), place);
  place.onclick = async () => {
    if(sending)return;
    if(items.some(i=>i.expiresAt<=Date.now()))return toast('File expired. Remove it and upload again.');
    sending = true;
    msg = '';
    draw();
    try {
      const { key } = await api('/orders', {
        ...who,
        shop: SHOP_SLUG || S.slug,
        paymentMethod: payMethod,
        total: total(),
        items: items.map(({ c, thumb, ...rest }) => rest)
      });
      items = [];document.querySelector('.pm-toast')?.remove();
      wasUnpaid = payMethod !== 'counter';
      showPaidDone = false;
      history.replaceState({},'',location.pathname+location.search+'#'+key);
      $('app').inert=false;$('bar').hidden=true;$('app').textContent='Loading order…';
      view = 'done';
      sending = false;
      return track();
    } catch (x) {
      msg = x.message;toast(msg);
    }
    sending = false;
    draw();
  };
}

function paint() {
  const a = $('app'), bar = $('bar');
  a.textContent = '';
  bar.textContent = '';
  bar.hidden = true;
  if (view === 'home') renderHome(a);
  else if (view === 'edit') renderEdit(a, bar);
  else if (view === 'pay') renderCheckout(a, bar);
  a.inert=sending;
  if(!ready)a.querySelectorAll('.svc-card button').forEach(b=>b.disabled=true);
}

let tracked='',trackSeq=0,lastGatewayCheck=0;
async function track() {
  if(gatewayOpen)return;const seq=++trackSeq;
  clearTimeout(timer);
  if(document.hidden){timer=setTimeout(track,8000);return}
  const k = location.hash.slice(1);
  $('app').inert=false;
  if(!k)return;
  if(!/^[a-f0-9-]{36}$/i.test(k)){location.replace(location.pathname+location.search);return}
  try {
    const o = await api('/track/' + encodeURIComponent(k));
    if(seq!==trackSeq||location.hash.slice(1)!==k||gatewayOpen)return;
    if(['cashfree','razorpay'].includes(o.payment_method)&&o.checkoutStarted&&!o.paid&&o.status!=='Cancelled'&&!o.expired&&Date.now()-lastGatewayCheck>30000){
      lastGatewayCheck=Date.now();
      try{
        const result=await api('/track/'+k+'/reconcile',{});
        if(result.state==='paid'&&seq===trackSeq)return track();
      }catch{/* Keep tracking available during transient upstream outages. */}
      if(seq!==trackSeq||location.hash.slice(1)!==k||gatewayOpen)return;
    }
    const signature=JSON.stringify([o.checkoutStarted,o.payment_method,k,o.status,o.paid,o.utr,o.expired,showPaidDone]);
    if(tracked===signature&&!showPaidDone){
      if(o.status!=='Cancelled'&&!(o.paid&&o.status==='Delivered'))timer=setTimeout(track,6000);
      return;
    }
    if(o.paid)document.querySelector('.pm-toast')?.remove();
    if (o.shop) S.shop = o.shop;
    if (o.upi !== undefined) S.upi = o.upi;
    const payAmt = Number(o.pay_amount || o.total).toFixed(2);
    const isUpi = o.payment_method === 'upi' && !!S.upi;

    // Trigger celebration confirmation when payment flips from unpaid → paid
    if (o.paid && wasUnpaid) {
      wasUnpaid = false;
      showPaidDone = true;
    } else if (!o.paid) {
      wasUnpaid = true;
    }

    if (o.paid||o.expired||o.status==='Cancelled'||document.activeElement?.id !== 'utr') {
      tracked=signature;
      const a = $('app');
      a.textContent = '';
      $('bar').hidden = true;
      window.scrollTo(0, 0);

      const top = el('div', null, a, 'topbar');
      const tl = el('div', null, top, 'topbar-left');
      el('h1', S.shop || 'Print Store', tl, 'topbar-title');

      const pad = el('div', null, a, 'pad');

      if(o.receipt)renderReceipt(pad,o.receipt);
      // Animated Payment Successful interstitial before Order Status
      if (showPaidDone) {
        tracked="";
        const sc = el('section', null, pad, 'enter');
        sc.style.textAlign = 'center';
        sc.style.padding = '32px 20px';
        const badge = el('div', '✓', sc);
        badge.style.cssText = 'width:68px;height:68px;border-radius:999px;background:var(--green);color:#fff;font-size:2.2rem;font-weight:800;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;box-shadow:0 10px 26px rgba(38,128,24,0.3)';
        el('h2', 'Payment done successfully!', sc).style.fontSize = '1.35rem';
        el('p', `Order #${o.no} • ₹${payAmt} confirmed`, sc).style.color = 'var(--muted)';
        btn('View Order Status →', sc, () => { showPaidDone = false; track(); }, 'pri').style.width = '100%';
        sc.parentElement.prepend(sc);showPaidDone=false;timer=setTimeout(track,8000);
        return;
      }

      const s = el('section', null, pad, 'enter');
      const waitingUpi = isUpi && !o.paid && o.status !== 'Cancelled';

      if(o.expired&&!o.paid&&o.status==='New'&&!['cashfree','razorpay'].includes(o.payment_method)){
        el('h2','Order #'+o.no+' · Upload expired',s);
        el('p','Contact the shop before paying or uploading again.',s);
      }else if(['cashfree','razorpay'].includes(o.payment_method)&&!o.paid&&o.status!=='Cancelled'){
        el('h2','Order #'+o.no,s);
        el('p',S.shop+' · ₹'+payAmt,s);
        el('p','If you already paid, wait for confirmation before retrying.',s,'co-note');
        if(!o.expired){const pay=btn('Pay ₹'+payAmt+' with '+paymentName(o.payment_method),s,()=>payOnline(k,o,pay),'pri')}
        if(o.expired)el('p','Upload expired. Ask the shop for help if you were debited.',s);
        paymentControls(s,k,o);
      }else if (waitingUpi && !o.expired && o.utr) {
        // Dedicated "Payment Under Review" screen after customer submits 12-digit UTR
        const rvBadge = el('div', null, s, 'status-pill');
        rvBadge.style.cssText = 'background:#fff8e1;color:#8c5a00';
        el('span', null, rvBadge, 'status-dot').style.background = '#f59e0b';
        el('span', 'Payment Status: In Review', rvBadge);

        el('h2', `Order #${o.no} — Pending Payment Approval`, s).style.marginTop = '4px';
        el('p', `Your payment of ₹${payAmt} is under review.`, s).style.cssText = 'font-weight:700;color:var(--ink);margin:6px 0';
        el('div', `UTR submitted: ${o.utr}. Once approved by ${S.shop || 'the merchant'}, your payment status will update here automatically and your receipt will be ready to download.`, s, 'co-note');

        const ts = el('div', null, s, 'track-steps');
        ['Received', 'Approval', 'Printing', 'Ready'].forEach((label, n) => {
          el('div', label, ts, 'track-step' + (n <= 1 ? ' done' : ''));
        });

        el('small', 'Checking for merchant approval automatically…', s).style.cssText = 'display:block;text-align:center;color:var(--muted);margin:10px 0';
        btn('Refresh Status', s, () => { tracked = ''; track(); }, 'btn-outline-green').style.width = '100%';
      }else if (waitingUpi && !o.expired) {
        // Remove underlying card when showing Printman Scan QR Payment Modal (NO app redirects!)
        s.remove();
        const back = el('div', null, a, 'pg-backdrop');
        const modal = el('div', null, back, 'pg-modal');

        const head = el('div', null, modal, 'pg-head');
        const htop = el('div', null, head, 'pg-head-top');
        const brandPill = el('span', null, htop);
        brandPill.style.cssText = 'background:#fff;border-radius:10px;padding:4px 10px;display:inline-flex;align-items:center';
        const logoImg = el('img', null, brandPill, 'pm-logo');
        logoImg.src = '/logo.png';
        logoImg.alt = 'Printman';
        logoImg.style.cssText = 'height:24px;display:block';
        el('span', 'Order #' + o.no, htop, 'pg-shop');
        el('div', S.shop || 'Print Store', head, 'pg-shop');
        const ar = el('div', null, head, 'pg-amt-row');
        el('div', '₹' + payAmt, ar, 'pg-amt');
        btn('Pay at counter', ar, () => {
          back.remove();
          const fc = el('section', null, pad, 'enter');
          el('h2', `Order #${o.no} — Pay at counter`, fc);
          el('p', `Your order has been successfully placed to ${S.shop || 'the shop'}. Please pay ₹${payAmt} at the counter.`, fc);
          btn('Pay by UPI QR instead', fc, () => { tracked = ''; track(); }, 'btn-outline-green').style.width = '100%';
        }, 'pill-ghost');

        const body = el('div', null, modal, 'pg-body');

        // Lottie Order Placed Animation
        const lotWrap = el('div', null, body);
        lotWrap.style.cssText = 'text-align:center;margin-bottom:10px';
        const lot = el('iframe', null, lotWrap);
        lot.src = 'https://lottie.host/embed/b88f6cc1-c9fd-453e-9c1a-00d6a84fd2e2/dAsXTmWQSG.json';
        lot.title = 'Order placed';
        lot.style.cssText = 'width:110px;height:110px;border:0;margin:0 auto;display:block;pointer-events:none';
        el('div', `Order successfully placed to ${S.shop || 'the shop'}!`, lotWrap).style.cssText = 'font-size:0.9rem;font-weight:800;color:var(--green);margin-top:2px';
        el('small', 'Scan the QR or copy the UPI ID below to complete payment (no redirect).', lotWrap).style.color = 'var(--muted)';

        if (o.upiQr) {
          const qw = el('div', null, body, 'pg-qr-wrap');
          qw.style.marginTop = '10px';
          const im = el('img', null, qw);
          im.src = o.upiQr;
          im.alt = 'Scan UPI QR';
          el('small', 'Scan with GPay, PhonePe, Paytm or any UPI app.', qw);
          const dlQr = btn('Save QR Image', qw, () => {
            const dl = document.createElement('a');
            dl.href = o.upiQr;
            dl.download = `printman-order-${o.no}-qr.png`;
            dl.click();
          }, 'btn-outline-green');
          dlQr.style.cssText = 'display:block;margin:8px auto 0;padding:6px 14px;font-size:0.78rem';
        }

        // Copy UPI ID & Exact Amount box (NO app redirects!)
        const copyBox = el('div', null, body);
        copyBox.style.cssText = 'background:#f4f8f3;border:1.5px solid #c5e3bf;border-radius:14px;padding:12px;margin:10px 0';
        const vpaRow = el('div', null, copyBox, 'row');
        vpaRow.style.cssText = 'margin-top:0;flex-wrap:nowrap;gap:8px';
        const vpaCode = el('code', S.upi, vpaRow);
        vpaCode.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;background:#fff;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:0.82rem;font-weight:700';
        const copyVpa = btn('Copy UPI ID', vpaRow, async () => {
          try {
            await navigator.clipboard.writeText(S.upi);
            copyVpa.textContent = 'Copied! ✓';
            toast('UPI ID copied!');
            setTimeout(() => { copyVpa.textContent = 'Copy UPI ID'; }, 2000);
          } catch { toast('Select the UPI ID to copy it.'); }
        }, 'pri');
        copyVpa.style.cssText = 'padding:8px 12px;font-size:0.78rem;white-space:nowrap';

        const amtRow = el('div', null, copyBox, 'row');
        amtRow.style.cssText = 'margin-top:8px;flex-wrap:nowrap;gap:8px;align-items:center';
        el('small', `Exact amount: ₹${payAmt}`, amtRow).style.cssText = 'flex:1;font-weight:700;color:var(--ink)';
        const copyAmt = btn('Copy Amount', amtRow, async () => {
          try {
            await navigator.clipboard.writeText(payAmt);
            copyAmt.textContent = 'Copied! ✓';
            setTimeout(() => { copyAmt.textContent = 'Copy Amount'; }, 2000);
          } catch {}
        }, 'btn-outline-green');
        copyAmt.style.cssText = 'padding:5px 10px;font-size:0.75rem;white-space:nowrap';

        paymentControls(body, k, o);
        el('div', 'After submitting UTR, your payment enters review until approved by the merchant.', modal, 'pg-foot');
      } else {
        const sp = el('div', null, s, 'status-pill');
        el('span', null, sp, 'status-dot');
        el('span', o.status, sp);

        el('div', 'Order #' + o.no, s, 'big');
        el('p', `Total ₹${o.total} • ${o.paid ? 'Payment done successfully ✓' : o.status==='Cancelled'?'Cancelled':'Pay at counter'}`, s).style.color = o.paid ? 'var(--green)' : 'var(--muted)';

        if (o.status !== 'Cancelled') {
          const idx = ['New', 'Printing', 'Ready', 'Delivered'].indexOf(o.status);
          const ts = el('div', null, s, 'track-steps');
          ['Received', 'Printing', 'Ready', 'Picked up'].forEach((label, n) => {
            el('div', label, ts, 'track-step' + (n <= idx ? ' done' : ''));
          });
        }

        if (o.paid) {
          el('div', `Payment confirmed${o.utr ? ' (UTR ' + o.utr + ')' : ''}. Show Order #${o.no} at the counter.`, s, 'co-note');
        } else if (o.status !== 'Cancelled') {
          el('div', `Your order has been successfully placed to ${S.shop || 'the shop'}. Please pay ₹${o.total} at the counter when picking up your prints.`, s, 'co-note');
        }
      }

      btn('Start new order', pad, () => { location.href = SHOP_SLUG ? '/?shop=' + encodeURIComponent(SHOP_SLUG) : '/'; }, 'btn-outline-green').style.width = '100%';
    }
    timer = setTimeout(track, (!o.paid && isUpi) ? 3500 : 10000);
    return;
  } catch (x) {
    if(seq!==trackSeq||location.hash.slice(1)!==k)return;
    if(!tracked)$('app').textContent='Reconnecting to your order…';
    else toast('Status unavailable. Retrying shortly.');
  }
  timer = setTimeout(track, 10000);
}

document.addEventListener('visibilitychange',()=>{if(!document.hidden&&location.hash)track()});
api(SHOP_SLUG ? '/shop/' + encodeURIComponent(SHOP_SLUG) + '/settings' : '/settings').then(s => {
  document.documentElement.lang=lang;ready=true;S = s;
  document.title = s.shop || 'Print Store';
  location.hash ? track() : draw();
}).catch(x => {
  if(location.hash)return track();msg = x.message || 'Could not load shop prices.';
  draw();
});
