// Multi-tenant server for the centre app: one link, one account per centre,
// each centre's data stored separately in Postgres.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import engineCjs from './core/engine.cjs';
import { createHmac } from 'node:crypto';
import { hashPassword, verifyPassword, newSessionToken, newCenterCode, newId } from './core/auth.mjs';
import { openStore } from './core/store.mjs';

const { createEngine } = engineCjs;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8080);
const COOKIE = 'sc_session';
const SESSION_DAYS = 30;

/* ------------------------------------------------------------------ helpers */
function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function emptyCenterDoc({ centerId, centerCode, centerName, ownerName, ownerUsername, ownerId, phone }) {
  return {
    me: {
      user: { id: ownerId, name: ownerName, username: ownerUsername, role: 'owner' },
      center: { id: centerId, name: centerName, center_code: centerCode, location: '', logo: '' },
    },
    settings: { center_name: centerName, currency: 'جنيه' },
    users: [],
    teachers: [],
    groups: [],
    students: [],
    enrollments: [],
    invoices: [],
    payments: [],
    expenses: [],
    inventory: [],
    stocktakes: [],
    audit: [],
    attendanceRows: [],
    grades: [],
    templates: [],
    wallet_accruals: [],
    wallet_withdrawals: [],
    closing: {},
    reports: {},
    sessions: {},
    today: todayISO(),
  };
}

function sendJson(res, code, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readForm(req, limit = 256 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('الطلب كبير جدًا.'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  if (String(req.headers['content-type'] || '').includes('application/json')) {
    try { return JSON.parse(raw); } catch (e) { return {}; }
  }
  const out = {};
  for (const pair of raw.split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, ' '));
    const v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
    out[k] = v;
  }
  return out;
}

const ADMIN_LOGIN_HTML = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>دخول إدارة النظام</title>
<style>body{font-family:system-ui,sans-serif;background:#0f1b2b;color:#eaf2fb;display:grid;place-items:center;height:100vh;margin:0}
form{background:#16263a;padding:24px;border-radius:14px;width:300px}
input{width:100%;padding:10px;margin:6px 0 12px;border-radius:8px;border:1px solid #2a3b52;background:#0f1b2b;color:#eaf2fb}
button{width:100%;padding:11px;border:0;border-radius:9px;background:#2f7bd6;color:#fff;font-weight:700}</style>
<form method="post" action="/admin/login"><h2>إدارة النظام</h2>
<label>اسم المستخدم<input name="username" dir="ltr" required></label>
<label>كلمة المرور<input name="password" type="password" dir="ltr" required></label>
<button type="submit">دخول</button></form></html>`;

async function readJson(req, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('الطلب كبير جدًا.'), { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (e) {
    throw Object.assign(new Error('بيانات الطلب غير صحيحة.'), { status: 400 });
  }
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isHttps(req) {
  return String(req.headers['x-forwarded-proto'] || '').includes('https');
}

function sessionCookie(req, token, maxAgeSeconds) {
  const bits = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (isHttps(req)) bits.push('Secure');
  return bits.join('; ');
}

const publicUser = (u) => ({
  id: u.id, name: u.name, username: u.username, role: u.role,
  phone: u.phone || '', subject: u.subject || '', active: u.active === 0 ? 0 : 1,
  student_id: u.student_id || null,
});

const centerPublic = (doc) => {
  const center = Object.assign({}, (doc.me && doc.me.center) || {});
  const settings = doc.settings || {};
  center.name = settings.center_name || center.name || 'السنتر';
  return center;
};

/* ------------------------------------------------------------------ server */
let store = null;
let storeError = null;
let storeReady = null;

async function connectStore() {
  const tries = 12;
  for (let i = 1; i <= tries; i++) {
    try {
      store = await openStore();
      storeError = null;
      console.log('store ready');
      return store;
    } catch (err) {
      storeError = err;
      console.error('store connect attempt ' + i + ' failed: ' + (err && err.message));
      await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * i)));
    }
  }
  console.error('store unavailable after retries');
  return null;
}
storeReady = connectStore();
const locks = new Map();
async function withCenterLock(id, fn) {
  const prev = locks.get(id) || Promise.resolve();
  let release;
  const next = new Promise((r) => { release = r; });
  locks.set(id, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(id) === next) locks.delete(id);
  }
}

const hooks = {
  checkPassword: (user, plain) => verifyPassword(plain, user && user.password_hash),
  setPassword: (user, plain) => { user.password_hash = hashPassword(plain); },
};

async function startSession(res, req, centerId, userId) {
  const token = await store.createSession(centerId, userId, SESSION_DAYS);
  res.setHeader('Set-Cookie', sessionCookie(req, token, SESSION_DAYS * 24 * 3600));
  return token;
}

async function handleAuth(req, res, url, body, method) {
  const p = url.pathname;

  if (p === '/api/auth/register-center' && method === 'POST') {
    const centerName = String(body.center_name || '').trim();
    const ownerName = String(body.owner_name || '').trim();
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const phone = String(body.phone || '').trim();
    let code = String(body.center_code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (centerName.length < 2) return sendJson(res, 400, { error: 'اكتب اسم السنتر.' });
    if (ownerName.length < 2) return sendJson(res, 400, { error: 'اكتب اسمك.' });
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) return sendJson(res, 400, { error: 'اسم المستخدم لازم ٣ حروف على الأقل وحروف إنجليزي أو أرقام.' });
    if (password.length < 8) return sendJson(res, 400, { error: 'كلمة المرور لازم تكون ٨ حروف على الأقل.' });
    if (code && (code.length < 4 || code.length > 12)) return sendJson(res, 400, { error: 'كود السنتر من ٤ إلى ١٢ حرف/رقم.' });
    if (!code) {
      for (let i = 0; i < 8; i++) {
        const candidate = newCenterCode();
        if (!(await store.getCenterByCode(candidate))) { code = candidate; break; }
      }
    } else if (await store.getCenterByCode(code)) {
      return sendJson(res, 409, { error: 'كود السنتر مستخدم بالفعل. اختار كود تاني.' });
    }
    const existing = await store.getLogin(username);
    if (existing) return sendJson(res, 409, { error: 'اسم المستخدم مستخدم بالفعل. اختار اسم تاني.' });

    const centerId = newId('ctr');
    const ownerId = newId('usr');
    const doc = emptyCenterDoc({ centerId, centerCode: code, centerName, ownerName, ownerUsername: username, ownerId, phone });
    const owner = {
      id: ownerId, name: ownerName, username, role: 'owner', phone,
      active: 1, created_at: new Date().toISOString(), password_hash: hashPassword(password),
    };
    doc.users.push(owner);
    await store.createCenter({ id: centerId, code, name: centerName, data: doc });
    await store.replaceLogins(centerId, doc.users);
    await startSession(res, req, centerId, ownerId);
    return sendJson(res, 200, { user: publicUser(owner), center: centerPublic(doc), csrf_token: newSessionToken() });
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const code = String(body.center_code || '').trim();
    let centerId = null;
    if (code) {
      const c = await store.getCenterByCode(code);
      if (!c) return sendJson(res, 400, { error: 'كود السنتر غير صحيح.' });
      centerId = c.id;
    } else {
      const l = await store.getLogin(username.toLowerCase());
      if (!l) return sendJson(res, 400, { error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
      centerId = l.center_id;
    }
    const center = await store.getCenterById(centerId);
    if (!center) return sendJson(res, 400, { error: 'السنتر غير موجود.' });
    const user = (center.data.users || []).find((u) => String(u.username || '').toLowerCase() === username.toLowerCase());
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendJson(res, 400, { error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
    }
    if (user.active === 0) return sendJson(res, 403, { error: 'هذا الحساب معطّل. راجع مدير السنتر.' });
    await startSession(res, req, centerId, user.id);
    return sendJson(res, 200, { user: publicUser(user), center: centerPublic(center.data), csrf_token: newSessionToken() });
  }

  return null;
}

async function handleApi(req, res, url) {
  if (!store) {
    await Promise.race([storeReady, new Promise((r) => setTimeout(r, 8000))]);
    if (!store) return sendJson(res, 503, { error: 'الخدمة بتجهّز، استنى لحظة وجرّب تاني.' });
  }
  const method = req.method.toUpperCase();
  const p = url.pathname;
  const body = method === 'GET' || method === 'HEAD' ? {} : await readJson(req);
  const token = parseCookies(req)[COOKIE];

  if (p === '/api/auth/logout' && method === 'POST') {
    await store.deleteSession(token);
    res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
    return sendJson(res, 200, { ok: true });
  }

  const auth = await handleAuth(req, res, url, body, method);
  if (auth !== null) return auth;

  const session = await store.getSession(token);
  if (!session) return sendJson(res, 401, { error: 'يجب تسجيل الدخول أولًا.' });
  const center = await store.getCenterById(session.center_id);
  if (!center) return sendJson(res, 401, { error: 'يجب تسجيل الدخول أولًا.' });
  const doc = center.data;
  const user = (doc.users || []).find((u) => u.id === session.user_id);
  if (!user) return sendJson(res, 401, { error: 'يجب تسجيل الدخول أولًا.' });

  if (p === '/api/auth/me' && method === 'GET') {
    return sendJson(res, 200, { user: publicUser(user), center: centerPublic(doc), csrf_token: newSessionToken() });
  }

  if (p === '/api/settings') {
    if (method === 'GET') return sendJson(res, 200, doc.settings || {});
    if (method === 'POST') {
      if (user.role !== 'owner') return sendJson(res, 403, { error: 'الإعدادات متاحة للمالك فقط.' });
      const next = Object.assign({}, doc.settings || {}, body || {});
      Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
      doc.settings = next;
      if (next.center_name) {
        doc.me.center.name = next.center_name;
        doc.me.user.name = doc.me.user.name || user.name;
      }
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, next);
    }
  }

  // Everything else runs through the app's own API logic, scoped to this centre.
  const engine = createEngine(doc, session.user_id, hooks);
  let result;
  try {
    result = await withCenterLock(center.id, async () => engine.api(p + url.search, {
      method,
      body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body || {}),
    }));
  } catch (err) {
    const status = err && err.status ? err.status : 400;
    return sendJson(res, status, { error: (err && err.message) || 'حصل خطأ.' });
  }

  if (method !== 'GET' && method !== 'HEAD') {
    try {
      await store.saveCenter(center.id, doc);
      await store.replaceLogins(center.id, doc.users || []);
    } catch (err) {
      console.error('save failed', err);
      return sendJson(res, 500, { error: 'تعذر حفظ التغييرات. جرّب تاني.' });
    }
  }
  return sendJson(res, 200, result === undefined ? { ok: true } : result);
}

/* ------------------------------------------------------------------ admin */
const adminCookieValue = () => {
  const wantUser = process.env.PLATFORM_ADMIN_USER || '';
  const wantPass = process.env.PLATFORM_ADMIN_PASSWORD || '';
  return createHmac('sha256', `${wantUser}:${wantPass}`).update('center-admin').digest('hex');
};

function adminAuth(req) {
  const wantUser = process.env.PLATFORM_ADMIN_USER || '';
  const wantPass = process.env.PLATFORM_ADMIN_PASSWORD || '';
  if (!wantUser || !wantPass) return 'disabled';
  if (parseCookies(req).sc_admin === adminCookieValue()) return 'ok';
  const header = String(req.headers.authorization || '');
  if (header.startsWith('Basic ')) {
    const [u, ...rest] = Buffer.from(header.slice(6), 'base64').toString('utf8').split(':');
    if (u === wantUser && rest.join(':') === wantPass) return 'ok';
  }
  return 'deny';
}

const escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

async function handleAdmin(req, res, url) {
  if (!store) {
    await Promise.race([storeReady, new Promise((r) => setTimeout(r, 8000))]);
    if (!store) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><p dir="rtl">الخدمة بتجهّز، جرّب بعد لحظات.</p>');
    }
  }
  const state = adminAuth(req);

  if (url.pathname === '/admin/login' && req.method === 'POST') {
    const body = await readForm(req);
    const ok = String(body.username || '') === (process.env.PLATFORM_ADMIN_USER || '')
      && String(body.password || '') === (process.env.PLATFORM_ADMIN_PASSWORD || '');
    if (ok) {
      res.writeHead(302, { 'Set-Cookie': `sc_admin=${adminCookieValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`, Location: '/admin' });
      return res.end();
    }
    res.writeHead(302, { Location: '/admin' });
    return res.end();
  }

  if (state === 'disabled') {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<meta charset="utf-8"><p dir="rtl">لوحة إدارة النظام متوقفة: اضبط PLATFORM_ADMIN_USER و PLATFORM_ADMIN_PASSWORD.</p>');
  }
  if (state === 'deny') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>دخول إدارة النظام</title>
<style>body{font-family:system-ui,sans-serif;background:#0f1b2b;color:#eaf2fb;display:grid;place-items:center;height:100vh;margin:0}
form{background:#16263a;padding:24px;border-radius:14px;width:300px}
input{width:100%;padding:10px;margin:6px 0 12px;border-radius:8px;border:1px solid #2a3b52;background:#0f1b2b;color:#eaf2fb}
button{width:100%;padding:11px;border:0;border-radius:9px;background:#2f7bd6;color:#fff;font-weight:700}</style>
<form method="post" action="/admin/login"><h2>إدارة النظام</h2>
<label>اسم المستخدم<input name="username" dir="ltr" required></label>
<label>كلمة المرور<input name="password" type="password" dir="ltr" required></label>
<button type="submit">دخول</button></form></html>`);
  }



  if (url.pathname === '/admin/create' && req.method === 'POST') {
    const body = await readJson(req);
    const centerName = String(body.center_name || '').trim();
    const ownerName = String(body.owner_name || '').trim();
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    let code = String(body.center_code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    let err = '';
    if (centerName.length < 2 || ownerName.length < 2 || !/^[A-Za-z0-9_.-]{3,32}$/.test(username) || password.length < 8) {
      err = 'بيانات ناقصة أو غير صحيحة.';
    } else {
      if (!code) {
        for (let i = 0; i < 8; i++) {
          const candidate = newCenterCode();
          if (!(await store.getCenterByCode(candidate))) { code = candidate; break; }
        }
      } else if (await store.getCenterByCode(code)) {
        err = 'الكود مستخدم بالفعل.';
      }
      if (!err && await store.getLogin(username)) err = 'اسم المستخدم مستخدم بالفعل.';
    }
    if (err) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<meta charset="utf-8"><p dir="rtl">${escapeHtml(err)}</p><p dir="rtl"><a href="/admin">رجوع</a></p>`);
    }
    const centerId = newId('ctr');
    const ownerId = newId('usr');
    const doc = emptyCenterDoc({ centerId, centerCode: code, centerName, ownerName, ownerUsername: username, ownerId, phone: '' });
    doc.users.push({ id: ownerId, name: ownerName, username, role: 'owner', phone: '', active: 1, created_at: new Date().toISOString(), password_hash: hashPassword(password) });
    await store.createCenter({ id: centerId, code, name: centerName, data: doc });
    await store.replaceLogins(centerId, doc.users);
    res.writeHead(302, { Location: '/admin' });
    return res.end();
  }

  const rows = await store.listCenters();
  const list = rows.map((r) => `<tr><td>${escapeHtml(r.code)}</td><td>${escapeHtml(r.name)}</td><td>${r.users}</td><td>${new Date(r.created_at).toISOString().slice(0, 10)}</td></tr>`).join('');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>إدارة السناتر</title>
<style>body{font-family:system-ui,sans-serif;background:#0f1b2b;color:#eaf2fb;padding:24px;margin:0}
h1{font-size:22px}table{border-collapse:collapse;width:100%;max-width:760px;margin:18px 0}
td,th{border-bottom:1px solid #2a3b52;padding:8px;text-align:right;font-size:14px}
form{background:#16263a;padding:16px;border-radius:12px;max-width:760px}
input{background:#0f1b2b;border:1px solid #2a3b52;color:#eaf2fb;padding:8px;border-radius:8px;margin:4px 0;width:100%}
button{background:#2f7bd6;color:#fff;border:0;padding:10px 18px;border-radius:8px;font-weight:700;margin-top:8px}
label{display:block;font-size:13px;margin-top:8px}</style>
<h1>السناتر على النظام (${rows.length})</h1>
<table><tr><th>الكود</th><th>الاسم</th><th>المستخدمين</th><th>تاريخ الإنشاء</th></tr>${list || '<tr><td colspan="4">لا يوجد سناتر بعد</td></tr>'}</table>
<h2>إنشاء سنتر جديد</h2>
<form method="post" action="/admin/create">
<label>اسم السنتر<input name="center_name" required></label>
<label>اسم المالك<input name="owner_name" required></label>
<label>اسم المستخدم<input name="username" required dir="ltr"></label>
<label>كلمة المرور (٨ حروف على الأقل)<input name="password" required dir="ltr"></label>
<label>كود السنتر (اختياري)<input name="center_code" dir="ltr"></label>
<button type="submit">إنشاء</button></form></html>`);
}

/* ------------------------------------------------------------------ static */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };

async function serveStatic(req, res, url) {
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    return res.end(data);
  } catch (e) {
    // single-page app: unknown paths fall back to the app shell
    try {
      const data = await readFile(path.join(PUBLIC_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': TYPES['.html'] });
      return res.end(data);
    } catch (e2) {
      res.writeHead(404);
      return res.end('not found');
    }
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return await handleAdmin(req, res, url);
    if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true, db: !!store });
    return await serveStatic(req, res, url);
  } catch (err) {
    console.error('request failed', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'حصل خطأ في السيرفر.' });
    else res.end();
  }
});

server.listen(PORT, () => {
  console.log(`centre system on http://localhost:${PORT}`);
});

const shutdown = async () => { server.close(); if (store) await store.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
