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
  UPI_WEBHOOK_SECRET,
  CRON_SECRET,
  DISABLE_DEMO
} = process.env;

const FILE_TTL_MS = 15 * 60 * 1000; // 15 minutes auto-delete
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MISSING_ENV = !SUPABASE_URL || !KEY;
const SECRET = SESSION_SECRET || KEY || 'dev-missing-env';
const sb = MISSING_ENV ? null : createClient(SUPABASE_URL, KEY, { auth: { persistSession: false } });
const files = () => sb.storage.from('prints');

const DEMO_EMAIL = 'demo@printman.in';
const DEMO_PASS = 'Printman@123';

const app = express();
app.use(express.json({
  limit: '80kb',
  verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); }
}));

const bad = (m, code = 400) => Object.assign(Error(m), { code });
const h = f => (q, r, next) => f(q, r, next).catch(e => {
  if (!e.code || typeof e.code !== 'number') console.error(e);
  r.status(typeof e.code === 'number' ? e.code : 500).json({
    error: typeof e.code === 'number' ? e.message : 'Something went wrong on the server. Please try again.'
  });
});
const ok = ({ data, error }) => { if (error) throw error; return data; };
const uuid = /^[0-9a-f-]{36}$/i;
const slugRe = /^[a-z0-9][a-z0-9-]{1,40}$/;
const upiRe = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

// Guard against missing server environment variables
app.use('/api', (q, r, next) => {
  if (MISSING_ENV) {
    return r.status(503).json({
      error: 'Server not configured yet: add SUPABASE_URL, SUPABASE_SERVICE_KEY and ADMIN_PASSWORD in Vercel Environment Variables and redeploy.'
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
    onboarded: !!s.onboarded
  };
}

// Resolve shop from slug (or first active shop for root `/` fallback)
async function getShopBySlug(slug) {
  if (slug) {
    const clean = String(slug).trim().toLowerCase();
    const s = ok(await sb.from('shops').select('*').eq('slug', clean).eq('active', true).maybeSingle());
    if (!s) throw bad('Shop not found. Please scan a valid shop QR code.', 404);
    return s;
  }
  const s = ok(await sb.from('shops').select('*').eq('active', true).order('created_at', { ascending: true }).limit(1).maybeSingle());
  if (!s) {
    // Graceful fallback if no shops exist yet
    throw bad('No shop is active yet. Sign in at /admin.html to set up your shop.', 404);
  }
  return s;
}

// Auto-delete all files older than 15 minutes (scans root and every shop folder)
let lastCleanup = 0;
async function cleanupExpiredFiles(force = false) {
  if (!force && Date.now() - lastCleanup < 60 * 1000) return 0;
  lastCleanup = Date.now();
  try {
    const cutoff = Date.now() - FILE_TTL_MS;
    const toDelete = [];
    const rootList = await files().list('', { limit: 1000 });
    if (!rootList.error && Array.isArray(rootList.data)) {
      for (const entry of rootList.data) {
        if (!entry.id) {
          // Folder (shopId)
          const sub = await files().list(entry.name, { limit: 1000 });
          if (!sub.error && Array.isArray(sub.data)) {
            for (const f of sub.data) {
              const ts = Date.parse(f.created_at || f.updated_at || '');
              if (f.name && Number.isFinite(ts) && ts < cutoff) {
                toDelete.push(`${entry.name}/${f.name}`);
              }
            }
          }
        } else {
          const ts = Date.parse(entry.created_at || entry.updated_at || '');
          if (entry.name && Number.isFinite(ts) && ts < cutoff) {
            toDelete.push(entry.name);
          }
        }
      }
    }
    let removed = 0;
    for (let i = 0; i < toDelete.length; i += 100) {
      const batch = toDelete.slice(i, i + 100);
      const res = await files().remove(batch);
      if (!res.error) removed += batch.length;
    }
    return removed;
  } catch (e) {
    console.error('cleanupExpiredFiles error:', e);
    return 0;
  }
}

// Ensure demo test account exists (can be disabled with DISABLE_DEMO=true)
async function ensureDemoUser() {
  if (DISABLE_DEMO === 'true') return;
  const existing = ok(await sb.from('shop_users').select('id').eq('email', DEMO_EMAIL).maybeSingle());
  if (existing) return;
  const shopSlug = 'demo-print';
  let shop = ok(await sb.from('shops').select('*').eq('slug', shopSlug).maybeSingle());
  if (!shop) {
    shop = ok(await sb.from('shops').insert({
      slug: shopSlug,
      name: 'Demo Print Store',
      onboarded: false,
      active: true
    }).select('*').single());
  }
  await sb.from('shop_users').insert({
    shop_id: shop.id,
    email: DEMO_EMAIL,
    password_hash: hashPassword(DEMO_PASS),
    role: 'owner'
  });
}

function price(p, i, s) {
  const one = i.color ? Number(s.co_s) : Number(s.bw_s);
  const two = i.color ? Number(s.co_d) : Number(s.bw_d);
  const print = i.duplex ? Math.floor(p / 2) * two + (p % 2) * one : p * one;
  const bind = i.bind === 'staple' ? Number(s.staple) : i.bind === 'spiral' ? Number(s.spiral) : 0;
  return Math.round((print + bind) * i.copies * 100) / 100;
}

// ── Public / Cleanup routes ──
app.get('/api/cleanup', h(async (q, r) => {
  if (CRON_SECRET && q.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    throw bad('Unauthorized.', 401);
  }
  const deleted = await cleanupExpiredFiles(true);
  r.json({ ok: true, deleted, ttlMinutes: 15 });
}));

app.get('/api/settings', h(async (q, r) => {
  await cleanupExpiredFiles(false);
  const shop = await getShopBySlug(q.query.shop);
  r.json(publicShop(shop));
}));

app.get('/api/shop/:slug/settings', h(async (q, r) => {
  await cleanupExpiredFiles(false);
  const shop = await getShopBySlug(q.params.slug);
  r.json(publicShop(shop));
}));

app.post('/api/upload-url', h(async (q, r) => {
  await cleanupExpiredFiles(false);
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
  if (!pages) {
    await files().remove([objectPath]);
    throw bad('This file is locked, damaged or not a PDF or photo.');
  }
  const uploadedAt = Date.now();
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
  await cleanupExpiredFiles(false);
  const { name, phone, items, total, shop: shopSlug, paymentMethod } = q.body || {};
  const shop = await getShopBySlug(shopSlug);
  const chosenMethod = paymentMethod === 'upi' && shop.upi ? 'upi' : 'counter';
  const cleanName = typeof name === 'string' ? name.trim().slice(0, 60) : '';
  if (!cleanName || !/^\d{10}$/.test(phone)) {
    throw bad('Enter your name and 10-digit mobile number.');
  }
  if (!Array.isArray(items) || !items.length || items.length > 10) {
    throw bad('Add 1 to 10 files.');
  }
  const list = items.map(i => {
    const f = readToken(i.token);
    if (!f || f.shopId !== shop.id) throw bad('A file belongs to another shop or expired. Please upload again.');
    if (!Number.isInteger(i.copies) || i.copies < 1 || i.copies > 100) throw bad('Copies must be 1 to 100.');
    if (f.uploadedAt && Date.now() - f.uploadedAt > FILE_TTL_MS) {
      files().remove([f.path || `${shop.id}/${f.id}`]).catch(() => {});
      throw bad('A file expired after 15 minutes. Please upload it again.', 410);
    }
    const o = {
      color: !!i.color,
      duplex: !!i.duplex,
      land: !!i.land,
      bind: ['staple', 'spiral'].includes(i.bind) ? i.bind : 'none',
      copies: i.copies
    };
    return {
      id: f.id,
      path: f.path || `${shop.id}/${f.id}`,
      name: f.name,
      pages: f.pages,
      type: f.type,
      uploadedAt: f.uploadedAt,
      ...o,
      amount: price(f.pages, o, shop)
    };
  });
  const sum = Math.round(list.reduce((a, i) => a + i.amount, 0) * 100) / 100;
  if (sum !== total) throw bad('Prices changed. Reload the page and try again.', 409);

  // Generate unique micro-paise offset for UPI orders (UPILerify-style anti-collision)
  let payAmount = sum;
  if (chosenMethod === 'upi') {
    const pending = await sb.from('orders')
      .select('pay_amount,total')
      .eq('shop_id', shop.id)
      .eq('paid', false)
      .neq('status', 'Cancelled');
    const used = new Set((pending.data || []).map(x => Number(x.pay_amount || x.total).toFixed(2)));
    for (let paise = 1; paise <= 99; paise++) {
      const candidate = Math.round((sum + paise / 100) * 100) / 100;
      if (!used.has(candidate.toFixed(2))) { payAmount = candidate; break; }
    }
  }

  const totalPages = list.reduce((a, i) => a + i.pages * i.copies, 0);
  const orderRow = {
    shop_id: shop.id,
    name: cleanName,
    phone,
    items: list,
    total: sum,
    payment_method: chosenMethod,
    pay_amount: payAmount
  };
  let ins = await sb.from('orders').insert(orderRow).select('key,no').single();
  // Fallback if user hasn't re-run setup.sql for payment_method/pay_amount columns yet
  if (ins.error && /payment_method|pay_amount/i.test(ins.error.message || '')) {
    ins = await sb.from('orders').insert({ shop_id: shop.id, name: cleanName, phone, items: list, total: sum }).select('key,no').single();
  }
  const o = ok(ins);

  // Save repeat-customer record (name, phone, stats only — NEVER saves the document)
  const existing = await sb.from('customers').select('*').eq('shop_id', shop.id).eq('phone', phone).maybeSingle();
  if (!existing.error && existing.data) {
    await sb.from('customers').update({
      name: cleanName,
      orders_count: Number(existing.data.orders_count || 0) + 1,
      pages_count: Number(existing.data.pages_count || 0) + totalPages,
      total_spent: Math.round((Number(existing.data.total_spent || 0) + sum) * 100) / 100,
      last_order_at: new Date().toISOString()
    }).eq('id', existing.data.id);
  } else {
    await sb.from('customers').insert({
      shop_id: shop.id,
      name: cleanName,
      phone,
      orders_count: 1,
      pages_count: totalPages,
      total_spent: sum,
      last_order_at: new Date().toISOString()
    });
  }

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
  let shopName = 'Print Store', upi = '';
  if (shop_id) {
    const sh = await sb.from('shops').select('name,upi').eq('id', shop_id).maybeSingle();
    if (sh.data) { shopName = sh.data.name || shopName; upi = sh.data.upi || ''; }
  }
  let upiUrl = '', upiQr = '';
  if (!paid && status !== 'Cancelled' && upi) {
    upiUrl = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(shopName)}&am=${pay_amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Printman Order ' + no)}`;
    if (payment_method === 'upi') {
      upiQr = await QR.toDataURL(upiUrl, { width: 420, margin: 2, color: { dark: '#1c1c1c', light: '#ffffff' } });
    }
  }
  r.json({ no, status, total, pay_amount, payment_method, paid, utr, shop: shopName, upi, upiUrl, upiQr });
}));

// Signed UPI verification webhook (compatible with UPILerify / IMAP listeners / notification listeners)
// Header: x-webhook-signature = HMAC-SHA256 hex of raw JSON body using UPI_WEBHOOK_SECRET (or ADMIN_PASSWORD)
app.post('/api/webhooks/upi', h(async (q, r) => {
  const secret = UPI_WEBHOOK_SECRET || SUPER_PASS;
  if (!secret || secret.length < 10) throw bad('Webhook secret not configured on server.', 503);
  const sig = String(q.get('x-webhook-signature') || '').trim();
  const raw = q.rawBody || JSON.stringify(q.body || {});
  const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  if (!sig || !same(sig, expected)) throw bad('Invalid webhook signature.', 401);

  const utr = String(q.body?.utr || '').trim();
  const amount = Number(q.body?.amount);
  const orderNo = q.body?.orderNo ? Number(q.body.orderNo) : null;
  const shopSlug = q.body?.shop ? String(q.body.shop).trim().toLowerCase() : null;
  if (!/^\d{12}$/.test(utr) || !Number.isFinite(amount) || amount <= 0) {
    throw bad('Provide a valid 12-digit utr and positive amount.');
  }

  let query = sb.from('orders').select('*').eq('paid', false).neq('status', 'Cancelled');
  if (shopSlug) {
    const sh = await sb.from('shops').select('id').eq('slug', shopSlug).maybeSingle();
    if (!sh.data) throw bad('Shop not found.', 404);
    query = query.eq('shop_id', sh.data.id);
  }
  if (orderNo) query = query.eq('no', orderNo);

  const pending = ok(await query.order('at', { ascending: false }).limit(50));
  const match = pending.find(o => Math.abs(Number(o.pay_amount || o.total) - amount) < 0.005);
  if (!match) throw bad('No matching pending order found for this amount.', 404);

  const { error } = await sb.from('orders').update({
    paid: true,
    paid_at: new Date().toISOString(),
    utr
  }).eq('no', match.no);
  if (error) {
    if (error.code === '23505') throw bad('UTR already verified for another order.', 409);
    throw error;
  }
  r.json({ ok: true, orderNo: match.no, status: 'verified', amount });
}));

app.post('/api/track/:k/utr', h(async (q, r) => {
  const o = await findOrderByKey(q.params.k);
  const utr = String(q.body.utr);
  if (!/^\d{12}$/.test(utr)) throw bad('Enter the 12-digit UPI reference number.');
  if (o.paid || o.status === 'Cancelled') throw bad('This order does not need payment.');
  const { error } = await sb.from('orders').update({ utr }).eq('no', o.no);
  if (error) throw error.code === '23505' ? bad('That reference number is already used.') : error;
  r.json({});
}));

// ── Shopkeeper Auth (NO public sign-up) ──
app.post('/api/auth/login', h(async (q, r) => {
  const email = String(q.body?.email || '').trim().toLowerCase();
  const password = String(q.body?.password || '');
  if (!email || !password) throw bad('Enter your login ID and password.');
  if (email === DEMO_EMAIL) await ensureDemoUser();
  const user = ok(await sb.from('shop_users').select('*').eq('email', email).maybeSingle());
  if (!user || !verifyPassword(password, user.password_hash)) {
    await new Promise(res => setTimeout(res, 700));
    throw bad('Invalid login ID or password.', 401);
  }
  const shop = ok(await sb.from('shops').select('*').eq('id', user.shop_id).single());
  if (!shop.active) throw bad('This shop account is suspended. Contact Printman support.', 403);
  const token = signToken({
    uid: user.id,
    sid: shop.id,
    email: user.email,
    exp: Date.now() + SESSION_TTL_MS
  });
  r.json({ token, user: { email: user.email, role: user.role }, shop: publicShop(shop) });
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
  const header = q.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const data = readToken(token);
  if (!data || !data.sid || !data.exp || data.exp < Date.now()) {
    throw bad('Please sign in again.', 401);
  }
  q.auth = data;
  next();
});

const allShopRows = async (table, shopId, orderCol = 'at') => {
  let out = [];
  for (let n = 0; ; n += 1000) {
    const d = ok(await sb.from(table).select('*').eq('shop_id', shopId).order(orderCol, { ascending: false }).range(n, n + 999));
    out = out.concat(d);
    if (d.length < 1000) return out;
  }
};

// ── Multi-tenant SaaS routes (strictly scoped to q.auth.sid) ──
app.get('/api/saas/me', auth, h(async (q, r) => {
  const shop = ok(await sb.from('shops').select('*').eq('id', q.auth.sid).single());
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
  await cleanupExpiredFiles(false);
  const shop = ok(await sb.from('shops').select('*').eq('id', q.auth.sid).single());
  const orders = await allShopRows('orders', shop.id, 'at');
  const expenses = await allShopRows('expenses', shop.id, 'at');
  const customers = await allShopRows('customers', shop.id, 'total_spent');
  const host = q.get('x-forwarded-host') || q.get('host');
  const proto = q.get('x-forwarded-proto') || (host && host.startsWith('localhost') ? 'http' : 'https');
  const shopUrl = `${proto}://${host}/?shop=${encodeURIComponent(shop.slug)}`;
  const qr = await QR.toDataURL(shopUrl, { width: 640, margin: 2, color: { dark: '#1c1c1c', light: '#ffffff' } });
  r.json({ shop: publicShop(shop), orders, expenses, customers, shopUrl, qr });
}));

app.get('/api/saas/file/:no/:id', auth, h(async (q, r) => {
  const no = Number(q.params.no);
  const fileId = q.params.id;
  if (!Number.isInteger(no) || !uuid.test(fileId)) throw bad('Bad file request.');
  const o = ok(await sb.from('orders').select('no,shop_id,items,at').eq('no', no).eq('shop_id', q.auth.sid).maybeSingle());
  if (!o) throw bad('Order not found for your shop.', 404);
  const item = (o.items || []).find(i => i.id === fileId);
  if (!item) throw bad('File not found in this order.', 404);
  const objectPath = item.path || `${q.auth.sid}/${fileId}`;
  // Check 15-minute expiry
  const createdMs = item.uploadedAt || Date.parse(o.at);
  if (Number.isFinite(createdMs) && Date.now() - createdMs > FILE_TTL_MS) {
    await files().remove([objectPath]);
    throw bad('This file expired and was automatically deleted after 15 minutes.', 410);
  }
  const { data } = await files().createSignedUrl(objectPath, 120);
  if (!data) throw bad('File already deleted.', 404);
  r.json({ url: data.signedUrl });
}));

app.post('/api/saas/order/:no', auth, h(async (q, r) => {
  const no = Number(q.params.no);
  const o = ok(await sb.from('orders').select('*').eq('no', no).eq('shop_id', q.auth.sid).maybeSingle());
  if (!o) throw bad('Order not found.', 404);
  const { status, paid } = q.body || {};
  const u = {};
  if (status !== undefined) {
    if (!['New', 'Printing', 'Ready', 'Delivered', 'Cancelled'].includes(status)) throw bad('Bad status.');
    if (['Delivered', 'Cancelled'].includes(o.status)) throw bad('This order is closed.');
    if (status === 'Cancelled' && o.paid) throw bad('Refund and mark unpaid before cancelling.');
    u.status = status;
  }
  if (paid !== undefined) {
    if (paid && o.status === 'Cancelled') throw bad('This order is cancelled.');
    u.paid = !!paid;
    u.paid_at = paid ? new Date().toISOString() : null;
  }
  ok(await sb.from('orders').update(u).eq('no', o.no).eq('shop_id', q.auth.sid));
  if (['Delivered', 'Cancelled'].includes(u.status)) {
    const paths = (o.items || []).map(i => i.path || `${q.auth.sid}/${i.id}`);
    if (paths.length) await files().remove(paths);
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
  const updated = ok(await sb.from('shops').update(patch).eq('id', q.auth.sid).select('*').single());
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
  if (!email.includes('@') || password.length < 8) {
    throw bad('Provide a valid email and password (8+ chars).');
  }
  const shop = ok(await sb.from('shops').insert({ slug, name: shopName, onboarded: false, active: true }).select('*').single());
  ok(await sb.from('shop_users').insert({ shop_id: shop.id, email, password_hash: hashPassword(password), role: 'owner' }));
  r.json({ shop: publicShop(shop), email });
}));

module.exports = app;
