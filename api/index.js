const sales=require('../lib/sales');
const {bounded,middleware,cached}=require('../lib/runtime');
const gateway=require('../lib/gateway');
const express = require('express');
const crypto = require('crypto');
const QR = require('qrcode');
const { PDFDocument } = require('pdf-lib');
const { createClient } = require('@supabase/supabase-js');

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY: KEY,
  ADMIN_PASSWORD: SUPER_PASS,
  SESSION_SECRET,
  CRON_SECRET
} = process.env;

const FILE_TTL_MS = 15 * 60 * 1000; // 15 minutes auto-delete
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MISSING_ENV = !SUPABASE_URL || !KEY || !SESSION_SECRET || SESSION_SECRET.length<32;
const SECRET = SESSION_SECRET;
const sb = MISSING_ENV ? null : createClient(SUPABASE_URL, KEY, { global:{fetch:bounded},auth: { persistSession: false } });
const files = () => sb.storage.from('prints');

const app = express();
app.disable('x-powered-by');
app.use('/api',(q,r,next)=>middleware(q,r,next).catch(next));
app.use(express.json({
  limit: '80kb',
  verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); }
}));

const bad = (m, code = 400) => Object.assign(Error(m), { code });
const h = f => (q, r, next) => f(q, r, next).catch(e => {
  if (!e.code || typeof e.code !== 'number') console.error(JSON.stringify({id:r.get('X-Request-Id'),error:e.name||'operation_failed'}));
  r.status(typeof e.code === 'number' ? e.code : 500).json({
    error: typeof e.code === 'number' ? e.message : 'Something went wrong on the server. Please try again.'
  });
});
const ok = ({ data, error }) => { if (error) throw error; return data; };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const slugRe = /^[a-z0-9][a-z0-9-]{1,40}$/;
const upiRe = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

// Guard against missing server environment variables
app.use('/api', (q, r, next) => {
  if (MISSING_ENV) {
    return r.status(503).json({
      error: 'Server not configured yet: add SUPABASE_URL, SUPABASE_SERVICE_KEY and SESSION_SECRET (32+ characters) in Vercel Environment Variables and redeploy.'
    });
  }
  next();
});

// Crypto helpers
const mac = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const same = (a, b) => crypto.timingSafeEqual(
  crypto.createHash('sha256').update(String(a || '')).digest(),
  crypto.createHash('sha256').update(String(b || '')).digest()
);
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  const calc = crypto.scryptSync(String(pw), salt, 64);
  const target = Buffer.from(hex, 'hex');
  return calc.length === target.length && crypto.timingSafeEqual(calc, target);
}
function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + mac(body);
}
function readToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || !same(sig, mac(body))) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch {
    return null;
  }
}

function slugify(str) {
  const base = String(str || 'shop')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base.length >= 2 ? base : 'shop-' + crypto.randomBytes(2).toString('hex');
}

function publicShop(s) {
  return {
    id: s.id,
    slug: s.slug,
    shop: s.name || 'Print Store',
    name: s.name || 'Print Store',
    owner_name: s.owner_name || '',
    owner_age: s.owner_age || null,
    phone: s.phone || '',
    address: s.address || '',
    city: s.city || '',
    pincode: s.pincode || '',
    upi: s.upi || '',
    bwS: Number(s.bw_s),
    bwD: Number(s.bw_d),
    coS: Number(s.co_s),
    coD: Number(s.co_d),
    staple: Number(s.staple),
    spiral: Number(s.spiral),
    budget: Number(s.budget),
    onboarded: !!s.onboarded,
    services: {
      docs: s.services?.docs !== false,
      passport: s.services?.passport !== false,
      photos: s.services?.photos !== false,
      pvc: s.services?.pvc !== false
    }
  };
}

// Resolve shop from slug (or first active shop for root `/` fallback)
async function getShopBySlug(slug) {
  if (slug) {
    if(typeof slug!=='string'||!slugRe.test(slug))throw bad('Invalid shop link.');
    const clean = String(slug).trim().toLowerCase();
    const s = ok(await sb.from('shops').select('*').eq('slug', clean).eq('onboarded',true).eq('active', true).neq('slug','demo-print').maybeSingle());
    if (!s) throw bad('Shop not found. Please scan a valid shop QR code.', 404);
    return s;
  }
  const s = ok(await sb.from('shops').select('*').eq('active', true).eq('onboarded',true).neq('slug','demo-print').order('created_at', { ascending: true }).limit(1).maybeSingle());
  if (!s) {
    // Graceful fallback if no shops exist yet
    throw bad('No shop is active yet. Sign in at /admin.html to set up your shop.', 404);
  }
  return s;
}

async function cleanupExpiredFiles(){
  const rows=ok(await sb.rpc('pm_expired'));
  for(let n=0;n<rows.length;n+=100)ok(await files().remove(rows.slice(n,n+100).map(x=>x.name)));
  return rows.length;
}

const SIZE_MULT = { A4: 1, A3: 2, A2: 4, A1: 8 };
function price(p, i, s) {
  const one = i.color ? Number(s.co_s) : Number(s.bw_s);
  const two = i.color ? Number(s.co_d) : Number(s.bw_d);
  const mult = SIZE_MULT[i.size] || 1;
  const print = (i.duplex ? Math.floor(p / 2) * two + (p % 2) * one : p * one) * mult;
  const bind = i.bind === 'staple' ? Number(s.staple) : i.bind === 'spiral' ? Number(s.spiral) : 0;
  return Math.round((print + bind) * i.copies * 100) / 100;
}

// ── Public / Cleanup routes ──
app.get('/api/cleanup', h(async (q, r) => {
  if (!CRON_SECRET || CRON_SECRET.length<32 || q.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    throw bad('Unauthorized.', 401);
  }
  const deleted = await cleanupExpiredFiles();
  r.json({ ok: true, deleted, ttlMinutes: 15 });
}));

app.get('/api/settings', h(async (q, r) => {
  const shop = await getShopBySlug(q.query.shop);
  const {owner_name,owner_age,budget,id,...safe}=publicShop(shop);
  r.set('Cache-Control','public,max-age=5,stale-while-revalidate=25').json({...safe,razorpay:gateway.enabled(id),cashfree:gateway.enabled(id,'cashfree')});
}));

app.get('/api/shop/:slug/settings', h(async (q, r) => {
  const shop = await getShopBySlug(q.params.slug);
  const {owner_name,owner_age,budget,id,...safe}=publicShop(shop);
  r.set('Cache-Control','public,max-age=5,stale-while-revalidate=25').json({...safe,razorpay:gateway.enabled(id),cashfree:gateway.enabled(id,'cashfree')});
}));

app.post('/api/upload-url', h(async (q, r) => {
  const shop = await getShopBySlug(q.body?.shop);
  const id = crypto.randomUUID();
  const objectPath = `${shop.id}/${id}`;
  const signed = ok(await files().createSignedUploadUrl(objectPath));
  r.json({ id, shop: shop.slug, path: objectPath, url: signed.signedUrl, expiresInMinutes: 15 });
}));

app.post('/api/verify', h(async (q, r) => {
  const { id, name, shop: shopSlug } = q.body || {};
  if (!uuid.test(id)) throw bad('Upload again.');
  const shop = await getShopBySlug(shopSlug);
  const objectPath = `${shop.id}/${id}`;
  const b = Buffer.from(await ok(await files().download(objectPath)).arrayBuffer());
  let pages, type;
  try {
    if (b.subarray(0, 5).toString() === '%PDF-') {
      pages = (await PDFDocument.load(b)).getPageCount();
      type = 'application/pdf';
    } else if (b.subarray(0, 3).toString('hex') === 'ffd8ff') {
      pages = 1;
      type = 'image/jpeg';
    }
  } catch {}
  if (!pages||pages>2000) {
    await files().remove([objectPath]);
    throw bad('This file is locked, damaged or not a PDF or photo.');
  }
  const uploadedAt=Date.parse(ok(await sb.rpc('pm_uploaded',{path:objectPath})));
  if(!Number.isFinite(uploadedAt)||Date.now()>=uploadedAt+FILE_TTL_MS)throw bad('File expired.',410);
  const token = signToken({
    id,
    shopId: shop.id,
    path: objectPath,
    name: String(name || 'file').slice(0, 120),
    pages,
    type,
    uploadedAt
  });
  r.json({ pages, token, expiresAt: uploadedAt + FILE_TTL_MS });
}));

app.post('/api/orders', h(async (q, r) => {
  const { name, phone, items, total, shop: shopSlug, paymentMethod } = q.body || {};
  const shop = await getShopBySlug(shopSlug);
  const chosenMethod=paymentMethod;
  const upiAllowed = chosenMethod === 'upi' && !!shop.upi;
  if(chosenMethod!=='counter'&&!upiAllowed&&!gateway.enabled(shop.id,chosenMethod))throw bad('Select an available payment method.');
  const request_id=q.get('Idempotency-Key');
  if(!uuid.test(request_id))throw bad('Missing order request ID.');
  const request_hash=crypto.createHash('sha256').update(JSON.stringify(q.body)).digest('hex');
  const replay=async()=>{
    const old=ok(await sb.from('orders').select('key,no,request_hash').eq('shop_id',shop.id).eq('request_id',request_id).maybeSingle());
    if(!old)return false;
    if(old.request_hash!==request_hash)throw bad('Order request changed.',409);
    r.json({key:old.key,no:old.no});return true;
  };
  if(await replay())return;
  const cleanName = typeof name === 'string' ? name.trim().slice(0, 60) : '';
  if (typeof phone!=='string'||!cleanName || !/^\d{10}$/.test(phone)) {
    throw bad('Enter your name and 10-digit mobile number.');
  }
  if (!Array.isArray(items) || !items.length || items.length > 10) {
    throw bad('Add 1 to 10 files.');
  }
  const list = items.map(i => {
    const f = readToken(i.token);
    if (!f || !Number.isFinite(f.uploadedAt) || f.shopId !== shop.id) throw bad('A file belongs to another shop or expired. Please upload again.');
    if (!Number.isInteger(i.copies) || i.copies < 1 || i.copies > 100) throw bad('Copies must be 1 to 100.');
    if (f.uploadedAt && Date.now() - f.uploadedAt >= FILE_TTL_MS) {
      files().remove([f.path || `${shop.id}/${f.id}`]).catch(() => {});
      throw bad('A file expired after 15 minutes. Please upload it again.', 410);
    }
    const o = {
      color: !!i.color,
      duplex: !!i.duplex,
      land: !!i.land,
      size: ['A4', 'A3', 'A2', 'A1'].includes(i.size) ? i.size : 'A4',
      bind: ['staple', 'spiral'].includes(i.bind) ? i.bind : 'none',
      copies: i.copies
    };
    const rawFrom = i.pageFrom !== undefined ? Number(i.pageFrom) : 1;
    const rawTo = i.pageTo !== undefined ? Number(i.pageTo) : f.pages;
    if (!Number.isInteger(rawFrom) || !Number.isInteger(rawTo) || rawFrom < 1 || rawTo > f.pages || rawFrom > rawTo) {
      throw bad('Invalid page range selected.');
    }
    const selectedPages = rawTo - rawFrom + 1;
    return {
      id: f.id,
      path: f.path || `${shop.id}/${f.id}`,
      name: f.name,
      pages: selectedPages,
      totalPages: f.pages,
      pageFrom: rawFrom,
      pageTo: rawTo,
      type: f.type,
      uploadedAt: f.uploadedAt,
      ...o,
      amount: price(selectedPages, o, shop)
    };
  });
  const sum = Math.round(list.reduce((a, i) => a + i.amount, 0) * 100) / 100;
  if (sum !== total) throw bad('Prices changed. Reload the page and try again.', 409);

  if(chosenMethod!=='counter'&&sum<1)throw bad('Use counter payment for totals below ₹1.');
  const ins=await sb.from('orders').insert({shop_id:shop.id,name:cleanName,phone,items:list,total:sum,
    pay_amount:sum,payment_method:chosenMethod,payee:shop.upi,request_id,request_hash}).select('key,no').single();
  if(ins.error?.code==='23505'&&await replay())return;
  const o=ok(ins);
  r.json({ key: o.key, no: o.no });
}));

const findOrderByKey = async k => {
  const o = uuid.test(k) && ok(await sb.from('orders').select('*').eq('key', k).maybeSingle());
  if (!o) throw bad('Order not found.', 404);
  return o;
};


app.get('/api/track/:k', h(async (q, r) => {
  const o = await findOrderByKey(q.params.k);
  const { no, status, total, paid, utr, shop_id } = o;
  const payment_method = o.payment_method || 'counter';
  const pay_amount = Number(o.pay_amount || total);
  let shopName = 'Print Store', upi = '',seller={};
  if (shop_id) {
    const sh = await sb.from('shops').select('name,upi,address,city,pincode,phone').eq('id', shop_id).maybeSingle();
    if (sh.data) { seller=sh.data;shopName = sh.data.name || shopName; upi = o.payee ?? sh.data.upi ?? ''; }
  }
  let upiUrl = '', upiQr = '';
  const expired=!o.manual&&o.items.some(i=>Date.now()>=(i.uploadedAt||Date.parse(o.at))+FILE_TTL_MS);
  if (!expired && !paid && status !== 'Cancelled' && payment_method==='upi' && upi) {
    upiUrl = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(shopName)}&am=${pay_amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Printman Order ' + no)}`;
    if (payment_method === 'upi') {
      upiQr = await cached('upi:'+crypto.createHash('sha256').update(upiUrl).digest('hex'),()=>QR.toDataURL(upiUrl, { width: 420, margin: 2, color: { dark: '#1c1c1c', light: '#ffffff' } }));
    }
  }
  r.json({ no, status, total, pay_amount, payment_method, expired, paid, receipt:sales.receipt(o,seller),
    checkoutStarted:!!o.gateway_id,utr:paid?utr:o.submitted_utr, shop: shopName, upi, upiUrl, upiQr });
}));

// ── Signed webhook for self-hosted mynkdev-21/upi-gateway (order.paid / order.expired) ──
// Header: X-Webhook-Signature: t=<unix>,v1=<hmac_sha256_hex>
app.post('/api/webhooks/upi-gateway', h(async (q, r) => {
  const secret = process.env.UPI_GATEWAY_WEBHOOK_SECRET || '';
  if (!secret || secret.length < 16) throw bad('UPI gateway webhook secret not configured.', 503);
  const sigHeader = String(q.get('x-webhook-signature') || '');
  const parts = Object.fromEntries(sigHeader.split(',').map(p => p.trim().split('=')));
  const ts = Number(parts.t);
  const v1 = String(parts.v1 || '');
  if (!Number.isFinite(ts) || !v1 || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    throw bad('Invalid or expired webhook signature.', 401);
  }
  const raw = q.rawBody || JSON.stringify(q.body || {});
  const expectRaw = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const expectTs = crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
  if (!same(v1, expectRaw) && !same(v1, expectTs)) throw bad('Invalid webhook signature.', 401);

  const event = String(q.body?.event || q.body?.type || '').toLowerCase();
  const data = q.body?.data || q.body || {};
  const orderNo = Number(data.orderNo || data.order_no || String(data.reference || data.merchant_order_id || '').replace(/\D/g, ''));
  const shopId = process.env.UPI_GATEWAY_SHOP_ID || null;
  if (!Number.isInteger(orderNo) || orderNo <= 0) throw bad('Invalid order reference.');

  if (event === 'order.expired') {
    return r.json({ ok: true, event, ignored: true });
  }
  if (event !== 'order.paid') {
    return r.json({ ok: true, event, ignored: true });
  }
  const amount = Number(data.amount);
  const utr = String(data.utr || data.bank_ref || data.reference_id || '').trim();
  if (!Number.isFinite(amount) || amount <= 0) throw bad('Invalid amount.');
  if (utr && !/^\d{12}$/.test(utr)) throw bad('Invalid UTR.');

  let query = sb.from('orders').select('*').eq('no', orderNo).neq('status', 'Cancelled');
  if (shopId) query = query.eq('shop_id', shopId);
  const o = ok(await query.maybeSingle());
  if (!o) throw bad('Order not found.', 404);
  if (o.paid) return r.json({ ok: true, orderNo: o.no, alreadyPaid: true });
  if (Math.abs(Number(o.pay_amount || o.total) - amount) > 0.005) throw bad('Amount mismatch.', 409);

  const patch = { paid: true, paid_at: new Date().toISOString() };
  if (utr) patch.utr = utr;
  const upd = await sb.from('orders').update(patch).eq('no', o.no).eq('paid', false).select('no').maybeSingle();
  if (upd.error?.code === '23505') throw bad('UTR already used.', 409);
  ok(upd);
  r.json({ ok: true, orderNo: o.no, status: 'paid' });
}));

// ── Shopkeeper Auth (NO public sign-up) ──
app.post('/api/auth/login', h(async (q, r) => {
  const email = String(q.body?.email || '').trim().toLowerCase();
  const password = String(q.body?.password || '');
  if (!email || !password) throw bad('Enter your login ID and password.');
  if(email==='demo@printman.in'||password.length>256)throw bad('Invalid login ID or password.',401);
  const user = ok(await sb.from('shop_users').select('*').eq('email', email).maybeSingle());
  if (!user || !verifyPassword(password, user.password_hash)) {
    await new Promise(res => setTimeout(res, 700));
    throw bad('Invalid login ID or password.', 401);
  }
  const shop = ok(await sb.from('shops').select('*').eq('id', user.shop_id).single());
  if (!shop.active) throw bad('This shop account is suspended. Contact Printman support.', 403);
  // Optional second factor uses pre-provisioned Supabase Auth email accounts.
  if(process.env.REQUIRE_EMAIL_OTP==='true'){
    const anon=process.env.SUPABASE_ANON_KEY;
    if(!anon)throw bad('Email sign-in is unavailable.',503);
    const code=String(q.body.code||'');
    if(code&&!/^\d{6,10}$/.test(code))throw bad('Enter the code from your email.');
    const authClient=createClient(SUPABASE_URL,anon,{global:{fetch:bounded},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    if(!code){
      const {error}=await authClient.auth.signInWithOtp({email,options:{shouldCreateUser:false}});
      if(error)throw bad('Unable to send a code. Check enrollment or retry later.',429);
      return r.json({otp:true});
    }
    const check=await authClient.auth.verifyOtp({email,token:code,type:'email'});
    if(check.error||check.data.user?.email!==email)throw bad('Invalid or expired code.',401);
    await authClient.auth.signOut({scope:'local'});
  }
  const token = signToken({
    uid: user.id,
    sid: shop.id,
    email: user.email,
    version:mac(user.password_hash),
    exp: Date.now() + SESSION_TTL_MS
  });
  r.cookie('__Host-pm',token,{secure:true,httpOnly:true,sameSite:'strict',path:'/',maxAge:SESSION_TTL_MS});
  r.json({ user: { email: user.email, role: user.role }, shop: publicShop(shop) });
}));

app.post('/api/auth/forgot', h(async (q, r) => {
  const email = String(q.body?.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) throw bad('Enter your registered email ID.');
  await sb.from('password_resets').insert({ email: email.slice(0, 120) });
  r.json({
    ok: true,
    message: 'Reset request sent to Printman admin. Your new temporary password will be shared manually.'
  });
}));

// Auth middleware for SaaS shopkeeper routes
const auth = h(async (q, r, next) => {
  const token=q.get('cookie')?.match(/(?:^|;\s*)__Host-pm=([^;]+)/)?.[1];
  const data = readToken(token);
  if (!data || !data.sid || !data.exp || data.exp < Date.now()) {
    throw bad('Please sign in again.', 401);
  }
  const user=ok(await sb.from('shop_users').select('role,email,password_hash,shops!inner(*)').eq('id',data.uid).eq('shop_id',data.sid).maybeSingle());
  if(!user?.shops.active||!user.password_hash||!same(data.version,mac(user.password_hash))||user.email==='demo@printman.in'||!['owner','staff'].includes(user.role))throw bad('Access denied.',403);
  if(user.role!=='owner'&&!/^\/api\/saas\/(me|dashboard|receipt\/\d+|file\/[^/]+\/[^/]+|order\/\d+)$/.test(q.path))throw bad('Owner access required.',403);
  q.auth={...data,role:user.role,shop:user.shops};
  next();
});
gateway.routes(app,{sb,h,bad,ok,findOrderByKey,auth});
sales.register(app,{auth,h,sb,ok,bad,uuid,QR});
app.post('/api/auth/logout',(q,r)=>r.clearCookie('__Host-pm',{secure:true,httpOnly:true,sameSite:'strict',path:'/'}).json({ok:true}));

// ── Multi-tenant SaaS routes (strictly scoped to q.auth.sid) ──
app.get('/api/saas/me', auth, h(async (q, r) => {
  const shop = q.auth.shop;
  r.json({ email: q.auth.email, shop: publicShop(shop) });
}));

app.post('/api/saas/onboarding', auth, h(async (q, r) => {
  const b = q.body || {};
  const name = String(b.name || '').trim().slice(0, 80);
  const ownerName = String(b.owner_name || '').trim().slice(0, 60);
  const age = Number(b.owner_age);
  const address = String(b.address || '').trim().slice(0, 200);
  const city = String(b.city || '').trim().slice(0, 60);
  const pincode = String(b.pincode || '').trim().slice(0, 10);
  const phone = String(b.phone || '').trim();
  const upi = String(b.upi || '').trim().slice(0, 60);
  if (upi && !upiRe.test(upi)) throw bad('Enter a valid UPI ID (e.g. yourname@okaxis or 9876543210@ybl).');
  let slug = String(b.slug || '').trim().toLowerCase() || slugify(name);

  if (name.length < 2) throw bad('Enter your store name.');
  if (ownerName.length < 2) throw bad('Enter the shop owner name.');
  if (!Number.isInteger(age) || age < 18 || age > 100) throw bad('Enter a valid age (18 to 100).');
  if(pincode&&!/^[1-9]\d{5}$/.test(pincode))throw bad('Enter a six-digit PIN code.');
  if (address.length < 5) throw bad('Enter your shop address.');
  if (!/^\d{10}$/.test(phone)) throw bad('Enter a 10-digit shop phone number.');
  if (!slugRe.test(slug)) throw bad('Shop link code can only use lowercase letters, numbers, and hyphens.');

  // Check slug uniqueness (excluding own shop)
  const dup = ok(await sb.from('shops').select('id').eq('slug', slug).neq('id', q.auth.sid).maybeSingle());
  if (dup) throw bad('That shop link is already taken. Try a slightly different name.');

  const updated = ok(await sb.from('shops').update({
    slug,
    name,
    owner_name: ownerName,
    owner_age: age,
    address,
    city,
    pincode,
    phone,
    upi,
    onboarded: true
  }).eq('id', q.auth.sid).select('*').single());

  r.json({ shop: publicShop(updated) });
}));

app.get('/api/saas/dashboard', auth, h(async (q, r) => {
  const shop = q.auth.shop;
  const owner=q.auth.role==='owner';
  const origin=process.env.APP_ORIGIN||('https://'+process.env.VERCEL_URL);
  const page=Math.max(0,Math.min(10000,parseInt(q.query.page,10)||0));
  const kind=owner&&['expenses','customers'].includes(q.query.kind)?q.query.kind:'orders';
  const term=String(q.query.term||'').trim().slice(0,80);
  const rows=async k=>ok(await sb.rpc('pm_page',{sid:shop.id,kind:k,term:k===kind?term:'',skip_rows:k===kind?page*25:0}));
  const [orders,customers,expenses,stats]=await Promise.all([rows('orders'),owner?rows('customers'):[],owner?rows('expenses'):[],owner?sb.rpc('pm_stats',{sid:shop.id}).then(ok):{}]);
  const more=({orders,customers,expenses})[kind].length>25;
  const shopUrl = `${origin}/?shop=${encodeURIComponent(shop.slug)}`;
  const qr = await cached('qr:'+shopUrl,()=>QR.toDataURL(shopUrl, { width: 640, margin: 2, color: { dark: '#1c1c1c', light: '#ffffff' } }));
  r.json({ shop: publicShop(shop), orders:orders.slice(0,25), expenses:expenses.slice(0,25), customers:customers.slice(0,25), shopUrl, qr,stats,gateways:['cashfree','razorpay'].filter(m=>gateway.enabled(shop.id,m)),more,page,role:q.auth.role });
}));

app.get('/api/saas/file/:no/:id', auth, h(async (q, r) => {
  const no = Number(q.params.no);
  const fileId = q.params.id;
  if (!Number.isInteger(no) || !uuid.test(fileId)) throw bad('Bad file request.');
  const o = ok(await sb.from('orders').select('no,shop_id,items,at,status,payment_method,paid').eq('no', no).eq('shop_id', q.auth.sid).maybeSingle());
  if (!o) throw bad('Order not found for your shop.', 404);
  if(['Delivered','Cancelled'].includes(o.status)||(!o.paid&&gateway.hosted(o.payment_method)))throw bad('File unavailable.',403);
  const item = (o.items || []).find(i => i.id === fileId);
  if (!item) throw bad('File not found in this order.', 404);
  const objectPath = item.path || `${q.auth.sid}/${fileId}`;
  // Check 15-minute expiry
  const createdMs = item.uploadedAt || Date.parse(o.at);
  const seconds=Math.floor((createdMs+FILE_TTL_MS-Date.now())/1000);
  if (!Number.isFinite(seconds)||seconds<1) {
    await files().remove([objectPath]);
    throw bad('This file expired and was automatically deleted after 15 minutes.', 410);
  }
  const { data } = await files().createSignedUrl(objectPath, Math.min(seconds,120));
  if (!data) throw bad('File already deleted.', 404);
  r.json({ url: data.signedUrl });
}));

app.post('/api/saas/order/:no', auth, h(async (q, r) => {
  const no = Number(q.params.no);
  const o = ok(await sb.from('orders').select('*').eq('no', no).eq('shop_id', q.auth.sid).maybeSingle());
  if (!o) throw bad('Order not found.', 404);
  const { status, paid } = q.body || {};
  if(paid===true&&o.status==='New'&&!o.manual&&o.items?.some(i=>Date.now()>=(i.uploadedAt||Date.parse(o.at))+FILE_TTL_MS))
    throw bad('Upload expired. Check the print job before collecting payment.',409);
  if(status===undefined&&paid===undefined)throw bad('Missing update.');
  if(paid!==undefined&&(q.auth.role!=='owner'||(gateway.hosted(o.payment_method)&&o.gateway_id)||paid!==true||status!==undefined))throw bad('Invalid payment update.',403);
  if(gateway.hosted(o.payment_method)&&!o.paid&&status!==undefined&&(status!=='Cancelled'||o.gateway_id))throw bad('Check gateway payment first.',409);
  const u = {};
  if (status !== undefined) {
    if (!['New', 'Printing', 'Ready', 'Delivered', 'Cancelled'].includes(status)) throw bad('Bad status.');
    if (['Delivered', 'Cancelled'].includes(o.status)) throw bad('This order is closed.');
    if(status==='Delivered'&&!o.paid)throw bad('Receive payment before completing the order.',409);
    if(status==='Cancelled'&&o.paid)throw bad('Paid orders cannot be cancelled here.',409);
    u.status = status;
  }
  if (paid !== undefined) {
    if (paid && o.status === 'Cancelled') throw bad('This order is cancelled.');
    if(o.paid)throw bad('Already paid. Refresh this order.',409);
    const method=q.body.method;
    if(!['cash','upi'].includes(method))throw bad('Choose the payment method.');
    if(method==='upi'){
      if(!/^\d{12}$/.test(q.body.utr||''))throw bad('Confirm the bank credit and enter a valid UTR.');
      u.utr=String(q.body.utr);
    }
    u.payment_method=method;
    u.received_by=q.auth.uid;
    u.submitted_utr=null;
    if(q.body.complete===true||o.manual)u.status='Delivered';
    u.paid=true;
    u.paid_at = paid ? new Date().toISOString() : null;
  }
  let change=sb.from('orders').update(u).eq('no',o.no).eq('shop_id',q.auth.sid).eq('paid',o.paid).eq('status',o.status);
  if(gateway.hosted(o.payment_method)&&(status==='Cancelled'||paid))change=change.is('gateway_id',null);
  const written=await change.select('no').maybeSingle();
  if(written.error?.code==='23505')throw bad('This reference was used on another order.',409);
  if(!ok(written))throw bad('Refresh order.',409);
  if (!o.manual&&['Delivered', 'Cancelled'].includes(u.status)) {
    const paths = (o.items || []).map(i => i.path || `${q.auth.sid}/${i.id}`);
    if(paths.length)try{ok(await files().remove(paths))}catch{console.warn(JSON.stringify({event:'cleanup_retry_scheduled'}))}
  }
  r.json({});
}));

app.post('/api/saas/settings', auth, h(async (q, r) => {
  const b = q.body || {};
  const patch = {};
  if (b.name !== undefined) patch.name = String(b.name).trim().slice(0, 80);
  if (b.owner_name !== undefined) patch.owner_name = String(b.owner_name).trim().slice(0, 60);
  if (b.owner_age !== undefined) {
    const a = Number(b.owner_age);
    if (!Number.isInteger(a) || a < 18 || a > 100) throw bad('Enter a valid age (18 to 100).');
    patch.owner_age = a;
  }
  if (b.address !== undefined) patch.address = String(b.address).trim().slice(0, 200);
  if (b.city !== undefined) patch.city = String(b.city).trim().slice(0, 60);
  if (b.pincode !== undefined) patch.pincode = String(b.pincode).trim().slice(0, 10);
  if (b.phone !== undefined) patch.phone = String(b.phone).trim().slice(0, 15);
  if (b.upi !== undefined) {
    const cleanUpi = String(b.upi).trim().slice(0, 60);
    if (cleanUpi && !upiRe.test(cleanUpi)) throw bad('Enter a valid UPI ID (e.g. yourname@okaxis or 9876543210@ybl).');
    patch.upi = cleanUpi;
  }

  if(patch.address!==undefined&&patch.address.length<5)throw bad('Enter the complete shop address.');
  if(patch.pincode&&!/^[1-9]\d{5}$/.test(patch.pincode))throw bad('Enter a six-digit PIN code.');
  if(patch.phone!==undefined&&!/^\d{10}$/.test(patch.phone))throw bad('Enter a 10-digit mobile.');
  for (const [bodyKey, colKey] of [
    ['bwS', 'bw_s'], ['bwD', 'bw_d'], ['coS', 'co_s'], ['coD', 'co_d'],
    ['staple', 'staple'], ['spiral', 'spiral'], ['budget', 'budget']
  ]) {
    if (b[bodyKey] !== undefined) {
      const v = Number(b[bodyKey]);
      if (!Number.isFinite(v) || v < 0 || v >= 1e7) throw bad('Enter valid amounts.');
      patch[colKey] = v;
    }
  }
  if (b.services && typeof b.services === 'object') {
    patch.services = {
      docs: b.services.docs !== false,
      passport: b.services.passport !== false,
      photos: b.services.photos !== false,
      pvc: b.services.pvc !== false
    };
  }
  let upd = await sb.from('shops').update(patch).eq('id', q.auth.sid).select('*').single();
  if (upd.error && /services/i.test(upd.error.message || '')) {
    delete patch.services;
    upd = await sb.from('shops').update(patch).eq('id', q.auth.sid).select('*').single();
  }
  const updated = ok(upd);
  r.json({ shop: publicShop(updated) });
}));

app.post('/api/saas/expense', auth, h(async (q, r) => {
  const note = String(q.body?.note || '').trim().slice(0, 80);
  const amount = Number(q.body?.amount);
  if (!note || !Number.isFinite(amount) || amount <= 0 || amount >= 1e7) {
    throw bad('Enter item and valid amount.');
  }
  ok(await sb.from('expenses').insert({ shop_id: q.auth.sid, note, amount }));
  r.json({});
}));

app.delete('/api/saas/expense/:id', auth, h(async (q, r) => {
  const id = Number(q.params.id);
  if (!Number.isInteger(id)) throw bad('Invalid expense ID.');
  ok(await sb.from('expenses').delete().eq('id', id).eq('shop_id', q.auth.sid));
  r.json({});
}));

// ── Super Admin: create new shopkeeper accounts (ONLY you can call this) ──
app.post('/api/super/shops', h(async (q, r) => {
  if (!SUPER_PASS || SUPER_PASS.length < 10 || !same(q.get('x-super-key'), SUPER_PASS)) {
    throw bad('Forbidden.', 403);
  }
  const email = String(q.body?.email || '').trim().toLowerCase();
  const password = String(q.body?.password || '');
  const shopName = String(q.body?.name || 'New Print Shop').trim().slice(0, 80);
  const slug = String(q.body?.slug || slugify(shopName)).trim().toLowerCase();
  if (email.length < 4 || password.length < 8) {
    throw bad('Provide a valid login ID (4+ chars) and password (8+ chars).');
  }
  if(!slugRe.test(slug)||password.length>256)throw bad('Check shop code and password.');
  const shop=ok(await sb.rpc('pm_shop',{code:slug,title:shopName,login:email,pwh:hashPassword(password)}).single());
  r.json({ shop: publicShop(shop), email });
}));

app.use((err,q,r,next)=>r.status(err.status===413?413:400).json({error:'Invalid request.'}));
module.exports = app;
module.exports.config = {api:{bodyParser:false}};
