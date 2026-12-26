const express = require('express');
const crypto = require('crypto');
const QR = require('qrcode');
const { PDFDocument } = require('pdf-lib');
const { createClient } = require('@supabase/supabase-js');

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY: KEY,
  ADMIN_PASSWORD: PASS,
  CRON_SECRET
} = process.env;

const FILE_TTL_MS = 15 * 60 * 1000; // 15 minutes auto-delete
const MISSING_ENV = !SUPABASE_URL || !KEY;
const sb = MISSING_ENV ? null : createClient(SUPABASE_URL, KEY, { auth: { persistSession: false } });
const files = () => sb.storage.from('prints');

const app = express();
app.use(express.json({ limit: '50kb' }));

const bad = (m, code = 400) => Object.assign(Error(m), { code });
const h = f => (q, r) => f(q, r).catch(e => {
  if (!e.code || typeof e.code !== 'number') console.error(e);
  r.status(typeof e.code === 'number' ? e.code : 500).json({
    error: typeof e.code === 'number' ? e.message : 'Something went wrong on the server. Please try again.'
  });
});
const ok = ({ data, error }) => { if (error) throw error; return data; };
const uuid = /^[0-9a-f-]{36}$/;

// Guard against missing server environment variables with a clear message
app.use('/api', (q, r, next) => {
  if (MISSING_ENV) {
    return r.status(503).json({
      error: 'Server not configured yet: add SUPABASE_URL, SUPABASE_SERVICE_KEY and ADMIN_PASSWORD in Vercel Environment Variables and redeploy.'
    });
  }
  next();
});

const settings = async () => ok(await sb.from('settings').select('data').eq('id', 1).single()).data;
const mac = s => crypto.createHmac('sha256', KEY).update(s).digest('base64url');
const same = (a, b) => crypto.timingSafeEqual(
  crypto.createHash('sha256').update(String(a || '')).digest(),
  crypto.createHash('sha256').update(String(b || '')).digest()
);

// Automatically deletes any file in Supabase Storage older than 15 minutes
let lastCleanup = 0;
async function cleanupExpiredFiles(force = false) {
  if (!force && Date.now() - lastCleanup < 60 * 1000) return 0; // throttle to once/min per warm instance
  lastCleanup = Date.now();
  try {
    const list = await files().list('', { limit: 1000, sortBy: { column: 'created_at', order: 'asc' } });
    if (list.error || !Array.isArray(list.data) || !list.data.length) return 0;
    const cutoff = Date.now() - FILE_TTL_MS;
    const expired = list.data
      .filter(f => {
        const ts = Date.parse(f.created_at || f.updated_at || '');
        return f.name && Number.isFinite(ts) && ts < cutoff;
      })
      .map(f => f.name);
    if (!expired.length) return 0;
    // Remove in batches of 100
    let removed = 0;
    for (let i = 0; i < expired.length; i += 100) {
      const batch = expired.slice(i, i + 100);
      const res = await files().remove(batch);
      if (!res.error) removed += batch.length;
    }
    return removed;
  } catch (e) {
    console.error('cleanupExpiredFiles error:', e);
    return 0;
  }
}

function price(p, i, s) {
  const one = i.color ? s.coS : s.bwS;
  const two = i.color ? s.coD : s.bwD;
  const print = i.duplex ? Math.floor(p / 2) * two + (p % 2) * one : p * one;
  const bind = i.bind === 'staple' ? s.staple : i.bind === 'spiral' ? s.spiral : 0;
  return Math.round((print + bind) * i.copies * 100) / 100;
}

// Health / manual or external cron cleanup endpoint
app.get('/api/cleanup', h(async (q, r) => {
  if (CRON_SECRET && q.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    throw bad('Unauthorized.', 401);
  }
  const deleted = await cleanupExpiredFiles(true);
  r.json({ ok: true, deleted, ttlMinutes: 15 });
}));

app.get('/api/settings', h(async (q, r) => {
  await cleanupExpiredFiles(false);
  r.json(await settings());
}));

app.post('/api/upload-url', h(async (q, r) => {
  await cleanupExpiredFiles(false);
  const id = crypto.randomUUID();
  const signed = ok(await files().createSignedUploadUrl(id));
  r.json({ id, url: signed.signedUrl, expiresInMinutes: 15 });
}));

app.post('/api/verify', h(async (q, r) => {
  const { id, name } = q.body || {};
  if (!uuid.test(id)) throw bad('Upload again.');
  const b = Buffer.from(await ok(await files().download(id)).arrayBuffer());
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
    await files().remove([id]);
    throw bad('This file is locked, damaged or not a PDF or photo.');
  }
  const uploadedAt = Date.now();
  const body = Buffer.from(JSON.stringify({ id, name: String(name || 'file').slice(0, 120), pages, type, uploadedAt })).toString('base64url');
  r.json({ pages, token: body + '.' + mac(body), expiresAt: uploadedAt + FILE_TTL_MS });
}));

app.post('/api/orders', h(async (q, r) => {
  await cleanupExpiredFiles(false);
  const { name, phone, items, total } = q.body || {};
  const s = await settings();
  if (typeof name !== 'string' || !name.trim() || !/^\d{10}$/.test(phone)) {
    throw bad('Enter your name and 10-digit mobile number.');
  }
  if (!Array.isArray(items) || !items.length || items.length > 10) {
    throw bad('Add 1 to 10 files.');
  }
  const list = items.map(i => {
    const [body, sig] = String(i.token).split('.');
    if (!sig || !same(sig, mac(body))) throw bad('Add the file again.');
    if (!Number.isInteger(i.copies) || i.copies < 1 || i.copies > 100) throw bad('Copies must be 1 to 100.');
    const f = JSON.parse(Buffer.from(body, 'base64url'));
    if (f.uploadedAt && Date.now() - f.uploadedAt > FILE_TTL_MS) {
      files().remove([f.id]).catch(() => {});
      throw bad('A file expired after 15 minutes. Please upload it again.', 410);
    }
    const o = {
      color: !!i.color,
      duplex: !!i.duplex,
      land: !!i.land,
      bind: ['staple', 'spiral'].includes(i.bind) ? i.bind : 'none',
      copies: i.copies
    };
    return { ...f, ...o, amount: price(f.pages, o, s) };
  });
  const sum = Math.round(list.reduce((a, i) => a + i.amount, 0) * 100) / 100;
  if (sum !== total) throw bad('Prices changed. Reload the page and try again.', 409);
  const o = ok(await sb.from('orders').insert({ name: name.trim().slice(0, 60), phone, items: list, total: sum }).select('key').single());
  r.json({ key: o.key });
}));

const find = async k => {
  const o = uuid.test(k) && ok(await sb.from('orders').select('*').eq('key', k).maybeSingle());
  if (!o) throw bad('Order not found.', 404);
  return o;
};

app.get('/api/track/:k', h(async (q, r) => {
  const { no, status, total, paid, utr } = await find(q.params.k);
  r.json({ no, status, total, paid, utr });
}));

app.post('/api/track/:k/utr', h(async (q, r) => {
  const o = await find(q.params.k);
  const utr = String(q.body.utr);
  if (!/^\d{12}$/.test(utr)) throw bad('Enter the 12-digit UPI reference number.');
  if (o.paid || o.status === 'Cancelled') throw bad('This order does not need payment.');
  const { error } = await sb.from('orders').update({ utr }).eq('no', o.no);
  if (error) throw error.code === '23505' ? bad('That reference number is already used.') : error;
  r.json({});
}));

app.use('/api/admin', (q, r, next) => {
  if (PASS && PASS.length >= 10 && same(q.get('x-pass'), PASS)) return next();
  setTimeout(() => r.status(401).json({ error: 'Wrong password.' }), 1500);
});

const all = async t => {
  let out = [];
  for (let n = 0; ; n += 1000) {
    const d = ok(await sb.from(t).select('*').order('at', { ascending: false }).range(n, n + 999));
    out = out.concat(d);
    if (d.length < 1000) return out;
  }
};

app.get('/api/admin/data', h(async (q, r) => {
  await cleanupExpiredFiles(true);
  const url = 'https://' + q.get('host') + '/';
  r.json({ orders: await all('orders'), expenses: await all('expenses'), s: await settings(), url, qr: await QR.toDataURL(url, { width: 600 }) });
}));

app.get('/api/admin/file/:id', h(async (q, r) => {
  if (!uuid.test(q.params.id)) throw bad('Bad file.');
  // Double-check 15-minute expiry before issuing a download link
  const info = await files().list('', { search: q.params.id, limit: 1 });
  const f = info.data && info.data.find(x => x.name === q.params.id);
  if (f) {
    const ts = Date.parse(f.created_at || f.updated_at || '');
    if (Number.isFinite(ts) && Date.now() - ts > FILE_TTL_MS) {
      await files().remove([q.params.id]);
      throw bad('File expired and was automatically deleted after 15 minutes.', 410);
    }
  }
  const { data } = await files().createSignedUrl(q.params.id, 120);
  if (!data) throw bad('File already deleted.', 404);
  r.json({ url: data.signedUrl });
}));

app.post('/api/admin/order/:no', h(async (q, r) => {
  const o = ok(await sb.from('orders').select('*').eq('no', +q.params.no).single());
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
  ok(await sb.from('orders').update(u).eq('no', o.no));
  if (['Delivered', 'Cancelled'].includes(u.status)) {
    await files().remove(o.items.map(i => i.id));
  }
  r.json({});
}));

app.post('/api/admin/settings', h(async (q, r) => {
  const s = await settings();
  for (const k in s) {
    const v = q.body[k];
    if (k === 'shop' || k === 'upi') s[k] = String(v).trim().slice(0, 60);
    else {
      if (typeof v !== 'number' || !(v >= 0 && v < 1e7)) throw bad('Enter valid amounts.');
      s[k] = v;
    }
  }
  ok(await sb.from('settings').update({ data: s }).eq('id', 1));
  r.json({});
}));

app.post('/api/admin/expense', h(async (q, r) => {
  const { note, amount } = q.body || {};
  if (!note || !(amount > 0 && amount < 1e7)) throw bad('Enter item and amount.');
  ok(await sb.from('expenses').insert({ note: String(note).slice(0, 80), amount }));
  r.json({});
}));

module.exports = app;
