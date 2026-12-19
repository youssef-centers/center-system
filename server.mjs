// Multi-tenant server for the centre app: one link, one account per centre,
// each centre's data stored separately in Postgres.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import engineCjs from './core/engine.cjs';
import { createHmac } from 'node:crypto';
import { hashPassword, verifyPassword, newSessionToken, newCenterCode, newId, newPassword } from './core/auth.mjs';
import { openStore } from './core/store.mjs';
import { reportModel, renderReportPage, renderReportMissing, monthLabel } from './core/report.mjs';
import { statementModel, renderStatementPage, renderStatementMissing } from './core/statement.mjs';
import { studentsSheet, invoicesSheet, paymentsSheet, attendanceSheet, toXlsxBuffer, importTable } from './core/sheets.mjs';
import { parseTable } from './core/xlsx.mjs';
import { waConfig, waReady, sendTemplate, normalizePhone, renderBody, WA_TEMPLATES } from './core/wa.mjs';

const { createEngine } = engineCjs;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8080);
const BUILD = 'secure-2026-12-19e';
const COOKIE = 'sc_session';
const SESSION_DAYS = 30;

/* ------------------------------------------------------------------ helpers */
// The centre's day is Cairo's day. The host runs in UTC, so between midnight and
// 02:00 Cairo a plain local date still says yesterday and the dashboard and the
// attendance sheet disagree about which day they are on.
const CENTRE_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
});
function todayISO() {
  return CENTRE_DAY.format(new Date());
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

// A hand-written or damaged cookie ("%zz") throws inside decodeURIComponent.
// It is untrusted input, so it must not be able to take the request down.
const dec = (v) => { try { return decodeURIComponent(v); } catch (e) { return String(v); } };

function sendJson(res, code, obj, extraHeaders = {}) {
  // Every API answer goes through here, so a password hash cannot slip out on a
  // route that returns its payload directly instead of through the shared tail.
  const body = JSON.stringify(stripSecrets(obj));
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
    const k = dec((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, ' '));
    const v = i < 0 ? '' : dec(pair.slice(i + 1).replace(/\+/g, ' '));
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
    out[part.slice(0, i).trim()] = dec(part.slice(i + 1).trim());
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
  theme: LOOKS.includes(u.theme) ? u.theme : 'light',
});

// A password hash never leaves the server, whatever route produced the payload.
// The users screen needs names, roles and status, never the scrypt string.
const stripSecrets = (v) => {
  if (Array.isArray(v)) return v.map(stripSecrets);
  if (v && typeof v === 'object') {
    const out = {};
    Object.keys(v).forEach((k) => {
      if (k === 'password_hash' || k === 'password') return;
      out[k] = stripSecrets(v[k]);
    });
    return out;
  }
  return v;
};

// Used to spend the same scrypt work on a login that never reached a real user.
const DUMMY_HASH = hashPassword(newSessionToken());

// The looks a user can pick for their own screen. 'light' is the system's own
// theme and stays the default; the rest are the palettes from Yusuf's mockup.
const LOOKS = ['light', 'chalk-arch', 'carbon-deep', 'volt-obsidian', 'midnight-executive', 'royal-graphite'];

const centerPublic = (doc) => {
  const center = Object.assign({}, (doc.me && doc.me.center) || {});
  const settings = doc.settings || {};
  center.name = settings.center_name || center.name || 'السنتر';
  return center;
};

/* ------------------------------------------------------------------ server */

// The WhatsApp access token is a secret: it never travels back to a browser.
const maskSettings = (s) => {
  const out = Object.assign({}, s || {});
  if (out.wa_token) { out.wa_token_set = true; delete out.wa_token; }
  return out;
};

const requestOrigin = (req) => `${isHttps(req) ? 'https' : 'http'}://${req.headers.host || 'localhost'}`;

/* ---- subscription plans: a NULL expiry means unlimited ---- */
function planState(row) {
  const expires = row && row.plan_expires_at ? new Date(row.plan_expires_at) : null;
  const msLeft = expires ? expires.getTime() - Date.now() : null;
  return {
    plan: (row && row.plan) || (expires ? 'تجريبي' : 'مفتوح'),
    expires_at: expires ? expires.toISOString() : null,
    unlimited: !expires,
    expired: !!expires && msLeft <= 0,
    days_left: msLeft == null ? null : Math.ceil(msLeft / 86400000),
  };
}

const planMessage = (st) => `انتهت مدة اشتراك السنتر${st.expires_at ? ' في ' + String(st.expires_at).slice(0, 10) : ''}. بياناتك محفوظة زي ما هي ومفيش حاجة اتلغت — كلّم إدارة النظام لتجديد الاشتراك وهترجع تكمل من نفس المكان.`;

const TRIAL_DAYS = 30;

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const fileNameHeader = (name) => `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`;

function sendXlsx(res, name, buf) {
  res.writeHead(200, {
    'Content-Type': XLSX_MIME,
    'Content-Disposition': fileNameHeader(name),
    'Cache-Control': 'no-store',
    'Content-Length': buf.length,
  });
  res.end(buf);
}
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
async function acquireCenterLock(id) {
  const prev = locks.get(id) || Promise.resolve();
  let release;
  const next = new Promise((r) => { release = r; });
  const chain = prev.then(() => next);
  locks.set(id, chain);
  await prev;
  let done = false;
  const unlock = () => {
    if (done) return;
    done = true;
    clearTimeout(guard);
    release();
    if (locks.get(id) === chain) locks.delete(id);
  };
  // a request that never finishes must never park a centre's writes for ever
  const guard = setTimeout(() => {
    console.error('centre lock held over 60s, releasing:', id);
    unlock();
  }, 60000);
  return unlock;
}

async function withCenterLock(id, fn) {
  const unlock = await acquireCenterLock(id);
  try {
    return await fn();
  } finally {
    unlock();
  }
}

// Per-request hooks: any password change records the user so their sessions can be dropped.
const cleanPrefix = (v, fallback, max = 8) => {
  const out = String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9\-]/g, '').slice(0, max);
  return out || fallback;
};

function makeHooks(ctx) {
  const settings = (ctx && ctx.doc && ctx.doc.settings) || {};
  const studentPrefix = cleanPrefix(settings.code_prefix, 'S', 6);
  const invoicePrefix = cleanPrefix(settings.invoice_prefix, 'INV-', 8);
  return {
    studentCode: (n) => studentPrefix + String(n).padStart(5, '0'),
    invoiceNumber: (n) => invoicePrefix + String(n).padStart(4, '0'),
    checkPassword: (user, plain) => verifyPassword(plain, user && user.password_hash),
    setPassword: (user, plain) => {
      user.password_hash = hashPassword(plain);
      if (user && user.id) ctx.passwordChanged.push(user.id);
    },
  };
}

/* Login throttling.
   The address comes from the LAST hop of X-Forwarded-For: that is the address
   the platform's own proxy appends. Everything before it is whatever the client
   chose to send, so it can never be trusted.
   A hard lock only ever applies to one username from one address. That way a
   correct password from anywhere else still gets in, and one user's bad typing
   never blocks a different user who happens to share the address (mobile NAT).
   Failures also add a short delay to the attempt itself, counted per username
   and per address: it slows guessing down without locking anybody out. */
const MAX_FAILS = 8;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const SOFT_USER_FROM = 4;
const SOFT_IP_FROM = 10;
const SOFT_MAX_MS = 2500;
const loginAttempts = new Map();

// A small brake for the paths that cost the most (uploads, table previews):
// a fixed number of hits per key per window, then a short 429.
const tokenBuckets = new Map();
function takeToken(key, limit, windowMs) {
  const now = Date.now();
  const b = tokenBuckets.get(key) || { at: now, n: 0 };
  if (now - b.at > windowMs) { b.at = now; b.n = 0; }
  b.n += 1;
  if (tokenBuckets.size > 4000) tokenBuckets.clear();
  tokenBuckets.set(key, b);
  return b.n <= limit;
}
const softUser = new Map();
const softIp = new Map();

/* Which address in X-Forwarded-For is the caller.
   Checked against the live service: anything the client puts in that header
   survives at the FRONT of the chain, and the platform appends two hops after
   the caller it actually saw (its CDN edge, then its own internal proxy):
     [client-typed..., real caller, cdn edge, 10.x]
   So the caller sits PLATFORM_HOPS entries from the end. Typed values are
   ignored no matter how many the client sends. If the hosting shape ever
   changes, PLATFORM_HOPS is the one knob to turn. */
const PLATFORM_HOPS = Number(process.env.PLATFORM_HOPS || 2);
function clientIp(req) {
  const hops = String(req.headers['x-forwarded-for'] || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  if (!hops.length) return req.socket.remoteAddress || 'unknown';
  const i = hops.length - 1 - PLATFORM_HOPS;
  return i >= 0 ? hops[i] : hops[0];
}
const throttleKey = (req, username) => `${String(username || '').toLowerCase()}|${clientIp(req)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function lockedFor(key) {
  const e = loginAttempts.get(key);
  if (!e || !e.lockedUntil) return 0;
  const left = e.lockedUntil - Date.now();
  if (left <= 0) { loginAttempts.delete(key); return 0; }
  return Math.ceil(left / 60000);
}

function bumpCount(map, key) {
  const now = Date.now();
  let e = map.get(key);
  if (!e || now - e.firstAt > WINDOW_MS) { e = { count: 0, firstAt: now }; map.set(key, e); }
  e.count += 1;
  if (map.size > 5000) {
    for (const [k, v] of map) if (now - v.firstAt > WINDOW_MS) map.delete(k);
  }
  return e.count;
}
function countOf(map, key) {
  const e = map.get(key);
  if (!e) return 0;
  if (Date.now() - e.firstAt > WINDOW_MS) { map.delete(key); return 0; }
  return e.count;
}

// How long this attempt waits before the password is even checked.
function softDelayMs(req, username) {
  const byUser = countOf(softUser, String(username || '').toLowerCase());
  const byIp = countOf(softIp, clientIp(req));
  const userMs = byUser >= SOFT_USER_FROM ? 250 * (byUser - SOFT_USER_FROM + 1) : 0;
  const ipMs = byIp >= SOFT_IP_FROM ? 150 * (byIp - SOFT_IP_FROM + 1) : 0;
  return Math.min(SOFT_MAX_MS, Math.max(userMs, ipMs));
}

function noteFailure(key, req, username) {
  const now = Date.now();
  let e = loginAttempts.get(key);
  if (!e || now - e.firstAt > WINDOW_MS) { e = { count: 0, firstAt: now, lockedUntil: 0 }; loginAttempts.set(key, e); }
  e.count += 1;
  if (e.count >= MAX_FAILS) e.lockedUntil = now + LOCK_MS;
  if (req) {
    bumpCount(softUser, String(username || '').toLowerCase());
    bumpCount(softIp, clientIp(req));
  }
  return e;
}
const clearFailures = (key) => loginAttempts.delete(key);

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
    await store.setPlan(centerId, {
      plan: 'تجريبي',
      expiresAt: new Date(Date.now() + TRIAL_DAYS * 86400000).toISOString(),
      note: `${TRIAL_DAYS} يوم تجربة`,
    });
    await startSession(res, req, centerId, ownerId);
    return sendJson(res, 200, { user: publicUser(owner), center: centerPublic(doc), csrf_token: newSessionToken() });
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const code = String(body.center_code || '').trim();
    const tkey = throttleKey(req, username);
    const wait = lockedFor(tkey);
    if (wait > 0) {
      return sendJson(res, 429, { error: `محاولات دخول كتير غلط. جرّب تاني بعد ${wait} دقيقة.` });
    }
    const pause = softDelayMs(req, username);
    if (pause > 0) await sleep(pause);
    // One answer for every way a login can fail. A wrong password, a centre code
    // that does not exist and a username that is not in that centre all read the
    // same, and the centre code is only resolved once the credentials are in
    // hand: the reply must never tell a stranger whether a centre code is real.
    const failLogin = () => {
      const e = noteFailure(tkey, req, username);
      const left = e.lockedUntil ? Math.ceil((e.lockedUntil - Date.now()) / 60000) : 0;
      const hint = left > 0 ? ` اتقفل الحساب مؤقتًا ${left} دقيقة بعد محاولات كتير.` : '';
      return sendJson(res, 400, { error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' + hint });
    };
    let centerId = null;
    if (code) {
      const c = await store.getCenterByCode(code);
      centerId = c ? c.id : null;
    } else {
      const l = await store.getLogin(username.toLowerCase());
      centerId = l ? l.center_id : null;
    }
    if (!centerId) {
      // burn the same scrypt work as a real check so the answer is not a stopwatch
      verifyPassword(password, DUMMY_HASH);
      return failLogin();
    }
    const center = await store.getCenterById(centerId);
    if (!center) {
      verifyPassword(password, DUMMY_HASH);
      return failLogin();
    }
    const user = (center.data.users || []).find((u) => String(u.username || '').toLowerCase() === username.toLowerCase());
    if (!user || !verifyPassword(password, user.password_hash)) return failLogin();
    if (user.active === 0) return sendJson(res, 403, { error: 'هذا الحساب معطّل. راجع مدير السنتر.' });
    const plan = planState(await store.getPlan(centerId));
    if (plan.expired) return sendJson(res, 403, { error: planMessage(plan), plan_expired: true, plan });
    clearFailures(tkey);
    softUser.delete(username.toLowerCase());
    await startSession(res, req, centerId, user.id);
    return sendJson(res, 200, { user: publicUser(user), center: centerPublic(center.data), csrf_token: newSessionToken() });
  }

  return null;
}

/* ------------------------------------------------------- whatsapp triggers */
// Every message is queued with its rendered text; the worker decides whether it
// goes out live or is only recorded (dry) based on the centre's own settings.
async function enqueueForChange({ p, method, body, result, doc, centerId }) {
  const settings = doc.settings || {};
  const centerPhone = String(settings.phone || (doc.me && doc.me.center && doc.me.center.phone) || '');
  const findStu = (id) => (doc.students || []).find((s) => s.id === id) || {};
  const groupName = (id) => ((doc.groups || []).find((g) => g.id === id) || {}).name || 'المجموعة';
  const queue = [];

  const att = /^\/api\/attendance\/([^/]+)$/.exec(p);
  if (att && method === 'POST' && Array.isArray(body.records)) {
    const gid = att[1];
    for (const rec of body.records) {
      if (rec.status !== 'absent') continue;
      const s = findStu(rec.student_id);
      const phone = normalizePhone(s.guardian_phone);
      if (!phone) continue;
      queue.push({
        kind: 'absence', phone, name: s.name || '',
        vars: [s.guardian_name || 'ولي الأمر', s.name || '', groupName(gid), body.session_date || todayISO(), centerPhone || '—'],
      });
    }
  }

  if (p === '/api/finance/invoices' && method === 'POST' && result && Number(result.amount) > 0) {
    const s = findStu(body.student_id);
    const phone = normalizePhone(s.guardian_phone);
    if (phone) {
      queue.push({
        kind: 'invoice_due', phone, name: s.name || '',
        vars: [s.guardian_name || 'ولي الأمر', String(body.period_label || ''), s.name || '',
          String(result.amount), String(body.due_date || todayISO()), centerPhone || '—'],
      });
    }
  }

  if (p === '/api/finance/payments' && method === 'POST' && result && result.receipt_no) {
    const s = (doc.students || []).find((x) => String(x.code || '') === String(result.student_code || '')) || {};
    const phone = normalizePhone(s.guardian_phone);
    if (phone) {
      queue.push({
        kind: 'receipt', phone, name: s.name || result.student_name || '',
        vars: [s.guardian_name || 'ولي الأمر', s.name || result.student_name || '',
          String(result.amount), String(result.receipt_no), centerPhone || '—'],
      });
    }
  }

  for (const q of queue) {
    const text = renderBody(q.kind, q.vars);
    if (!text) continue;
    if (await store.waDuplicate(centerId, q.kind, q.phone, text)) continue;
    await store.enqueueWa({ centerId, kind: q.kind, toPhone: q.phone, studentName: q.name, body: text, payload: { vars: q.vars } });
  }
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
  // A write request holds the centre's lock from the moment its copy of the
  // document is read until its response is sent. Without that, two requests read
  // the same copy, both change it, and the later save silently erases the earlier
  // one: an invoice or a payment vanishing because a colleague saved at the same
  // second. Reads stay lock-free and keep serving from the cache.
  if (method !== 'GET' && method !== 'HEAD') {
    // One write at a time per centre, from the moment its copy of the document is
    // read until it is saved: otherwise two requests read the same copy, both
    // change it, and the later save erases the earlier one, silently losing an
    // invoice or a payment. Reads stay lock-free. The lock is always released.
    const unlock = await acquireCenterLock(session.center_id);
    try {
      return await handleCentreRequest(req, res, url, session, method, p, body, token);
    } finally {
      unlock();
    }
  }
  return handleCentreRequest(req, res, url, session, method, p, body, token);
}

async function handleCentreRequest(req, res, url, session, method, p, body, token) {
  const center = await store.getCenterById(session.center_id);
  if (!center) return sendJson(res, 401, { error: 'يجب تسجيل الدخول أولًا.' });
  const doc = center.data;
  // A centre flagged as a demo (the one we hand to prospects) keeps its accounts
  // and never loses records: everything else can be tried, but nothing here can
  // be deleted or have its password changed, so the shared login keeps working.
  if (doc.demo === true) {
    const blocked = method === 'DELETE'
      || /\/password$/.test(p)
      || p === '/api/auth/change-password'
      || /\/api\/users\/[^/]+\/status$/.test(p);
    if (blocked) {
      return sendJson(res, 403, { error: 'ده حساب عرض تجريبي: الحذف وتغيير كلمات المرور متقفلين عشان البيانات تفضل زي ما هي. تقدر تجرب أي حاجة تانية، ولو عايز سنترك الحقيقي ابعت لنا.' });
    }
  }

  const user = (doc.users || []).find((u) => u.id === session.user_id);
  if (!user) return sendJson(res, 401, { error: 'يجب تسجيل الدخول أولًا.' });
  // a disabled account loses its session at once, not when the cookie expires
  if (user.active === 0) {
    await store.deleteSession(token);
    res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
    return sendJson(res, 401, { error: 'هذا الحساب معطّل. راجع مدير السنتر.', disabled: true });
  }

  // an expired plan stops the whole centre from working; nothing is deleted
  if (p !== '/api/auth/logout') {
    const plan = planState(await store.getPlan(center.id));
    if (plan.expired) return sendJson(res, 402, { error: planMessage(plan), plan_expired: true, plan });
  }

  if (p === '/api/auth/me' && method === 'GET') {
    return sendJson(res, 200, { user: publicUser(user), center: centerPublic(doc), csrf_token: newSessionToken() });
  }

  if (p === '/api/settings') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'الإعدادات للمالك والسكرتارية بس.' });
    if (method === 'GET') return sendJson(res, 200, maskSettings(doc.settings || {}));
    if (method === 'POST') {
      if (user.role !== 'owner') return sendJson(res, 403, { error: 'الإعدادات متاحة للمالك فقط.' });
      const patch = Object.assign({}, body || {});
      delete patch.wa_token_set;
      // an empty token field means "keep the saved one"
      if ('wa_token' in patch && !String(patch.wa_token || '').trim()) delete patch.wa_token;
      const next = Object.assign({}, doc.settings || {}, patch);
      // a logo travels inside the settings document, so it must stay small
      const logo = String(next.logo || '');
      if (logo) {
        const cut = logo.indexOf(',');
        const bytes = cut < 0 ? logo.length : Math.floor((logo.length - cut - 1) * 3 / 4);
        if (bytes > 200 * 1024) return sendJson(res, 413, { error: 'اللوجو كبير — لازم يكون أقل من ٢٠٠ كيلوبايت.' });
      }
      Object.keys(next).forEach((k) => {
        const keepFalsy = k.startsWith('wa_');
        if (!next[k] && !keepFalsy) delete next[k];
      });
      doc.settings = next;
      if (next.center_name) {
        doc.me.center.name = next.center_name;
        doc.me.user.name = doc.me.user.name || user.name;
      }
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, maskSettings(next));
    }
  }

  /* ---- the look this user picked for their own screen ---- */
  if (p === '/api/me/theme' && method === 'POST') {
    const wanted = String((body && body.theme) || '').trim();
    if (!LOOKS.includes(wanted)) return sendJson(res, 400, { error: 'شكل غير معروف.' });
    user.theme = wanted;
    await store.saveCenter(center.id, doc);
    return sendJson(res, 200, { theme: wanted });
  }

  /* ---- this month against last month ---- */
  if (p === '/api/compare' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'المقارنة دي للمالك والسكرتارية بس.' });
    const today = todayISO();
    const monthOf = (iso) => String(iso || '').slice(0, 7);
    const thisMonth = monthOf(today);
    const prevOf = (m) => {
      const p2 = m.split('-').map(Number);
      const d = new Date(Date.UTC(p2[0], p2[1] - 2, 1));
      return d.toISOString().slice(0, 7);
    };
    const lastMonth = prevOf(thisMonth);
    const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    const label = (m) => (AR_MONTHS[Number(m.split('-')[1]) - 1] || m) + ' ' + m.split('-')[0];

    const sum = (rows, key, month) => rows.filter((r) => monthOf(r[key]) === month).reduce((a, r) => a + Number(r.amount || 0), 0);
    const payments = (doc.payments || []).filter((x) => !x.voided_at);
    const expenses = doc.expenses || [];
    const att = doc.attendanceRows || [];
    const attendanceFor = (month) => {
      const rows = att.filter((a) => monthOf(a.session_date) === month && a.status);
      const present = rows.filter((a) => a.status === 'present' || a.status === 'late').length;
      return { total: rows.length, present, pct: rows.length ? Math.round((present / rows.length) * 100) : null, absent: rows.filter((a) => a.status === 'absent').length };
    };
    const newStudents = (month) => (doc.students || []).filter((st) => monthOf(st.created_at) === month).length;

    const build = (month) => {
      const revenue = sum(payments, 'paid_at', month);
      const spent = sum(expenses, 'expense_date', month);
      return { month, label: label(month), revenue, expenses: spent, net: revenue - spent, attendance: attendanceFor(month), new_students: newStudents(month) };
    };
    const now = build(thisMonth);
    const before = build(lastMonth);
    const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : a ? 100 : 0);
    const rows = [
      { key: 'revenue', label: 'التحصيل', now: now.revenue, before: before.revenue, money: true },
      { key: 'expenses', label: 'المصروفات', now: now.expenses, before: before.expenses, money: true },
      { key: 'net', label: 'الصافي', now: now.net, before: before.net, money: true },
      { key: 'attendance', label: 'نسبة الحضور', now: now.attendance.pct, before: before.attendance.pct, money: false, unit: '%' },
      { key: 'absences', label: 'حالات الغياب', now: now.attendance.absent, before: before.attendance.absent, money: false },
      { key: 'new_students', label: 'طلاب جداد', now: now.new_students, before: before.new_students, money: false },
    ].map((r) => Object.assign(r, {
      change: r.now == null || r.before == null ? null : r.now - r.before,
      pct: r.now == null || r.before == null ? null : pct(r.now, r.before),
    }));
    return sendJson(res, 200, { this_month: now, last_month: before, rows });
  }

  /* ---- subscriptions that run out within the next week ---- */
  if (p === '/api/renewals' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية متابعة الاشتراكات.' });
    const today = todayISO();
    const days = Math.max(1, Math.min(60, Number(url.searchParams.get('days') || 7)));
    const addMonths = (iso, n) => {
      const p = String(iso).slice(0, 10).split('-').map(Number);
      const d = new Date(Date.UTC(p[0], p[1] - 1 + n, p[2]));
      return d.toISOString().slice(0, 10);
    };
    const diff = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
    const rows = [];
    (doc.enrollments || []).forEach((en) => {
      if (en.status && en.status !== 'active') return;
      const st = (doc.students || []).find((x) => x.id === en.student_id);
      const g = (doc.groups || []).find((x) => x.id === en.group_id);
      if (!st || !g || st.status === 'inactive') return;
      const start = String(en.start_date || today).slice(0, 10);
      let next = null;
      let remaining = null;
      let bought = null;
      if ((en.billing_cycle || 'monthly') === 'monthly') {
        let n = 1;
        next = addMonths(start, n);
        while (next <= today && n < 240) { n += 1; next = addMonths(start, n); }
      } else {
        // A package of sessions: it needs renewing when its block is used up, not
        // on a rolling count of eight.
        bought = Number(en.sessions_bought || 0);
        const from = String(en.block_started_at || start).slice(0, 10);
        const fromTs = en.block_started_ts || null;
        const seen = {};
        (doc.attendanceRows || []).forEach((a) => {
          if (a.student_id !== st.id || a.group_name !== g.name || !a.status) return;
          const d = String(a.session_date).slice(0, 10);
          if (d < from) return;
          if (fromTs && a.created_at && String(a.created_at) < fromTs) return;
          seen[d] = 1;
        });
        remaining = Math.max(0, bought - Object.keys(seen).length);
      }
      const daysLeft = next ? diff(today, next) : null;
      const due = next ? daysLeft <= days : remaining === 0;
      rows.push({
        student_id: st.id, code: st.code, name: st.name,
        guardian_name: st.guardian_name || '', guardian_phone: st.guardian_phone || '',
        group_id: g.id, group_name: g.name, cycle: en.billing_cycle || 'monthly',
        next_date: next, days_left: daysLeft, remaining_sessions: remaining,
        sessions_bought: bought, due,
      });
    });
    const dueRows = rows.filter((r) => r.due).sort((a, b) => {
      if (a.next_date && b.next_date) return a.next_date.localeCompare(b.next_date);
      return (a.remaining_sessions || 99) - (b.remaining_sessions || 99);
    });
    // rows = what needs attention now; all = every active subscription with its
    // own remaining count, so a screen can show a student's balance on demand.
    return sendJson(res, 200, { date: today, days, rows: dueRows, all: rows, count: dueRows.length, watched: rows.length });
  }

  /* ---- one group in full: its students and where each of them stands on money ---- */
  if (p.startsWith('/api/group-overview/') && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض المجموعة.' });
    const gid = dec(p.slice('/api/group-overview/'.length));
    const g = (doc.groups || []).find((x) => x.id === gid);
    if (!g) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    if (user.role === 'teacher' && g.teacher_id !== user.id) return sendJson(res, 403, { error: 'هذه المجموعة ليست مسندة إليك.' });

    const today = todayISO();
    const month = String(today).slice(0, 7);
    const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
    const money = (n) => Number(n || 0);
    const paidByInv = {};
    (doc.payments || []).forEach((pay) => {
      if (pay.voided_at) return;
      paidByInv[pay.invoice_id] = (paidByInv[pay.invoice_id] || 0) + money(pay.amount);
    });
    const lastPay = {};
    (doc.payments || []).forEach((pay) => {
      if (pay.voided_at || !pay.invoice_id) return;
      const d = String(pay.paid_at || pay.created_at || '').slice(0, 10);
      if (!d) return;
      if (!lastPay[pay.invoice_id] || d > lastPay[pay.invoice_id]) lastPay[pay.invoice_id] = d;
    });

    const enrollments = (doc.enrollments || []).filter((e) => e.group_id === gid && e.status !== 'dropped');
    const rows = enrollments.map((en) => {
      const st = (doc.students || []).find((x) => x.id === en.student_id) || {};
      const invoices = (doc.invoices || []).filter((i) => !i.voided_at && i.student_id === en.student_id
        && (i.group_name === g.name || i.enrollment_id === en.enrollment_id));
      const withBalance = invoices.map((i) => {
        const paid = i.paid != null ? money(i.paid) : (paidByInv[i.id] || 0);
        return { inv: i, paid, balance: Math.max(0, money(i.amount) - paid), paid_at: lastPay[i.id] || (i.paid_at ? String(i.paid_at).slice(0, 10) : '') };
      });
      const open = withBalance.filter((x) => x.balance > 0).sort((a, b) => String(a.inv.due_date || '').localeCompare(String(b.inv.due_date || '')));
      const settled = withBalance.filter((x) => x.balance <= 0).sort((a, b) => String(b.paid_at || '').localeCompare(String(a.paid_at || '')));
      const openTotal = open.reduce((a, x) => a + x.balance, 0);

      const att = (doc.attendanceRows || []).filter((a) => a.student_id === en.student_id && a.group_name === g.name && a.status);
      const monthAtt = att.filter((a) => String(a.session_date).slice(0, 10).slice(0, 7) === month);
      const present = monthAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
      const absent = monthAtt.filter((a) => a.status === 'absent').length;

      const cycle = en.billing_cycle || g.billing_cycle || 'monthly';
      let sessionsUsed = null;
      let sessionsBought = null;
      let remaining = null;
      if (cycle !== 'monthly') {
        sessionsBought = Number(en.sessions_bought || 0) || null;
        const from = String(en.block_started_at || en.start_date || today).slice(0, 10);
        const fromTs = en.block_started_ts || null;
        const seen = {};
        att.forEach((a) => {
          const d = String(a.session_date).slice(0, 10);
          if (d < from) return;
          if (fromTs && a.created_at && String(a.created_at) < fromTs) return;
          seen[d] = 1;
        });
        sessionsUsed = Object.keys(seen).length;
        remaining = sessionsBought == null ? null : Math.max(0, sessionsBought - sessionsUsed);
      }

      // The state comes from the invoice itself: fully paid, part of it paid, or
      // nothing paid yet. Nothing here is typed by hand.
      const byDue = invoices.slice().sort((a, b) => String(b.due_date || '').localeCompare(String(a.due_date || '')));
      const current = open.length ? open[0].inv : (byDue[0] || null);
      let state = 'none';
      let daysLate = null;
      let daysLeft = null;
      let period = '';
      let amount = 0;
      let paidAmount = 0;
      let remainingAmount = 0;
      if (current) {
        const rec = withBalance.find((x) => x.inv.id === current.id) || { paid: 0, balance: money(current.amount), paid_at: '' };
        amount = money(current.amount);
        paidAmount = money(rec.paid);
        remainingAmount = money(rec.balance);
        period = current.period_label || '';
        const due = String(current.due_date || today).slice(0, 10);
        if (remainingAmount <= 0) state = 'paid';
        else if (paidAmount > 0) state = 'partial';
        else state = 'unpaid';
        if (remainingAmount > 0) {
          if (due < today) daysLate = dayDiff(due, today);
          else daysLeft = dayDiff(today, due);
        }
        amount = remainingAmount > 0 ? remainingAmount : amount;
      }

      const label = state === 'paid'
        ? 'مدفوع'
        : state === 'partial'
          ? 'دفع جزء — فاضل ' + remainingAmount.toLocaleString('en-US') + ' ج.م'
          : state === 'unpaid'
            ? 'لم يدفع — ' + amount.toLocaleString('en-US') + ' ج.م'
            : 'مفيش فاتورة';

      return {
        id: st.id || en.student_id, code: st.code || '', name: st.name || '',
        guardian_name: st.guardian_name || '', guardian_phone: st.guardian_phone || '',
        state, label, period, amount, paid_amount: paidAmount, remaining: remainingAmount,
        invoice_id: current ? current.id : '',
        invoice_amount: current ? money(current.amount) : 0,
        due_date: current ? String(current.due_date || '').slice(0, 10) : '',
        days_late: daysLate, days_left: daysLeft, late: daysLate != null,
        paid_at: state === 'paid' ? ((withBalance.find((x) => current && x.inv.id === current.id) || {}).paid_at || '') : '',
        invoices_open: open.length, invoices_paid: settled.length,
        cycle, sessions_bought: sessionsBought, sessions_used: sessionsUsed, remaining_sessions: remaining,
        attended_month: present, absent_month: absent,
        followup_count: (doc.followups || []).filter((f) => f.student_id === en.student_id && f.group_id === gid).length,
        last_followup: (doc.followups || []).filter((f) => f.student_id === en.student_id && f.group_id === gid)
          .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0] || null,
      };
    }).sort((a, b) => {
      const rank = { unpaid: 0, partial: 1, none: 2, paid: 3 };
      const d = (rank[a.state] ?? 9) - (rank[b.state] ?? 9);
      return d || String(a.name).localeCompare(String(b.name), 'ar');
    });

    const teacher = (doc.teachers || []).find((t) => t.id === g.teacher_id) || (doc.users || []).find((u) => u.id === g.teacher_id) || {};
    const count = (s) => rows.filter((r) => r.state === s).length;
    const monthPayments = (doc.payments || []).filter((pay) => !pay.voided_at
      && String(pay.paid_at || '').slice(0, 7) === month
      && (doc.invoices || []).some((i) => i.id === pay.invoice_id && i.group_name === g.name));
    return sendJson(res, 200, {
      date: today,
      can_manage: user.role === 'owner' || user.role === 'secretary',
      group: {
        id: g.id, name: g.name || '', subject: g.subject || '', grade: g.grade || '',
        teacher_name: teacher.name || '', weekdays: g.weekdays || [], days_label: g.days_label || g.weekday || '',
        starts_at: g.starts_at || '', ends_at: g.ends_at || '', room: g.room || '',
        default_fee: money(g.default_fee), session_fee: g.session_fee == null ? null : money(g.session_fee),
        billing_cycle: g.billing_cycle || 'monthly', capacity: Number(g.capacity || 0), students: rows.length,
      },
      totals: {
        students: rows.length, paid: count('paid'), partial: count('partial'), unpaid: count('unpaid'), none: count('none'),
        late: rows.filter((r) => r.late).length,
        overdue_amount: rows.reduce((a, r) => a + (r.late ? r.remaining : 0), 0),
        open_amount: rows.reduce((a, r) => a + r.remaining, 0),
        collected_all: rows.reduce((a, r) => a + r.paid_amount, 0),
        collected_month: monthPayments.reduce((a, pay) => a + money(pay.amount), 0),
      },
      students: rows,
    });
  }

  /* ---- one student inside one group: attendance, grades and money ---- */
  if (p.startsWith('/api/group-student/') && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض ملف الطالب.' });
    const rest = p.slice('/api/group-student/'.length).split('/');
    const gid = dec(rest[0] || '');
    const sid = dec(rest[1] || '');
    const g = (doc.groups || []).find((x) => x.id === gid);
    if (!g) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    if (user.role === 'teacher' && g.teacher_id !== user.id) return sendJson(res, 403, { error: 'هذه المجموعة ليست مسندة إليك.' });
    const st = (doc.students || []).find((x) => x.id === sid);
    if (!st) return sendJson(res, 404, { error: 'الطالب غير موجود.' });
    const en = (doc.enrollments || []).find((e) => e.group_id === gid && e.student_id === sid) || null;
    const money = (n) => Number(n || 0);
    const today = todayISO();

    const paidByInv = {};
    (doc.payments || []).forEach((pay) => {
      if (pay.voided_at || !pay.invoice_id) return;
      paidByInv[pay.invoice_id] = (paidByInv[pay.invoice_id] || 0) + money(pay.amount);
    });

    const sessions = (doc.sessions && doc.sessions[gid]) || {};
    const hist = Object.keys(sessions).sort().map((d) => {
      const row = (sessions[d] || []).find((r) => r.student_id === sid);
      return row && row.status ? { date: d, status: row.status, note: row.note || '' } : null;
    }).filter(Boolean);
    const nOf = (x) => hist.filter((h) => h.status === x).length;
    const total = hist.length;
    const present = nOf('present') + nOf('late');

    const grades = (doc.grades || []).filter((x) => x.group_id === gid && x.student_id === sid)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .map((x) => ({ month: x.exam_month || '', title: x.exam_title || '', score: x.score, max_score: x.max_score,
        by: x.entered_by_name || '', at: String(x.created_at || '').slice(0, 10) }));

    const invoices = (doc.invoices || [])
      .filter((i) => !i.voided_at && i.student_id === sid && (i.group_name === g.name || (en && i.enrollment_id === en.enrollment_id)))
      .map((i) => {
        const paid = i.paid != null ? money(i.paid) : (paidByInv[i.id] || 0);
        const balance = Math.max(0, money(i.amount) - paid);
        return { id: i.id, number: i.number || '', period: i.period_label || '', amount: money(i.amount), paid: paid,
          balance: balance, due_date: String(i.due_date || '').slice(0, 10), open: balance > 0,
          late: balance > 0 && String(i.due_date || today).slice(0, 10) < today };
      })
      .sort((a, b) => String(b.due_date || '').localeCompare(String(a.due_date || '')));
    const billed = invoices.reduce((a, i) => a + i.amount, 0);
    const paidTotal = invoices.reduce((a, i) => a + i.paid, 0);
    const openTotal = invoices.reduce((a, i) => a + i.balance, 0);
    const payments = (doc.payments || [])
      .filter((pay) => !pay.voided_at && invoices.some((i) => i.id === pay.invoice_id))
      .sort((a, b) => String(b.paid_at || '').localeCompare(String(a.paid_at || '')))
      .slice(0, 6)
      .map((pay) => ({ receipt: pay.receipt_no || '', amount: money(pay.amount), method: pay.method || 'cash',
        at: String(pay.paid_at || '').slice(0, 10), by: pay.collected_by || '' }));

    const teacher = (doc.teachers || []).find((t) => t.id === g.teacher_id) || (doc.users || []).find((u) => u.id === g.teacher_id) || {};
    return sendJson(res, 200, {
      student: { id: st.id, name: st.name || '', code: st.code || '', grade: st.grade || '', status: st.status || 'active',
        guardian_name: st.guardian_name || '', guardian_phone: st.guardian_phone || '', student_phone: st.student_phone || '',
        notes: st.notes || '' },
      group: { id: g.id, name: g.name || '', subject: g.subject || '', teacher_name: teacher.name || '',
        days_label: g.days_label || g.weekday || '', starts_at: g.starts_at || '', ends_at: g.ends_at || '',
        default_fee: money(g.default_fee), billing_cycle: g.billing_cycle || 'monthly' },
      enrollment: en ? { fee: money(en.fee), discount: money(en.discount),
        billing_cycle: en.billing_cycle || g.billing_cycle || 'monthly',
        start_date: String(en.start_date || '').slice(0, 10), status: en.status || 'active' } : null,
      attendance: {
        total: total, present: present, absent: nOf('absent'), excused: nOf('excused'), late: nOf('late'),
        rate: total ? Math.round((present / total) * 100) : null,
        recent: hist.slice(-10).reverse(),
        absences: hist.filter((h) => h.status === 'absent' || h.status === 'excused').slice(-8).reverse(),
      },
      grades: grades,
      money: { billed: billed, paid: paidTotal, open: openTotal, invoices: invoices.slice(0, 8), payments: payments },
      can_manage: user.role === 'owner' || user.role === 'secretary',
    });
  }

  /* ---- the owner's week: who keeps missing, who is behind on money, whose block ran out ---- */
  if (p === '/api/weekly-report' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض التقرير الأسبوعي.' });
    const today = todayISO();
    const from = new Date(new Date(today + 'T00:00:00Z').getTime() - 6 * 86400000).toISOString().slice(0, 10);
    const money = (n) => Number(n || 0);
    const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

    // 1) missed more than once this week
    const missed = {};
    (doc.attendanceRows || []).forEach((a) => {
      const d = String(a.session_date || '').slice(0, 10);
      if (!d || d < from || d > today) return;
      if (a.status !== 'absent') return;
      const key = a.student_id + '|' + (a.group_name || '');
      const rec = missed[key] || { student_id: a.student_id, name: '', group: a.group_name || '', count: 0, dates: [] };
      rec.count += 1;
      rec.dates.push(d);
      missed[key] = rec;
    });
    const absentees = Object.keys(missed).map((k) => {
      const rec = missed[k];
      const st = (doc.students || []).find((x) => x.id === rec.student_id) || {};
      return { name: st.name || '', code: st.code || '', group: rec.group, count: rec.count,
        dates: rec.dates.sort().slice(-4), guardian_phone: st.guardian_phone || '' };
    }).filter((r) => r.count >= 2).sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name), 'ar'));

    // 2) behind on money
    const paidByInv = {};
    (doc.payments || []).forEach((pay) => {
      if (pay.voided_at || !pay.invoice_id) return;
      paidByInv[pay.invoice_id] = (paidByInv[pay.invoice_id] || 0) + money(pay.amount);
    });
    const lateBy = {};
    (doc.invoices || []).forEach((inv) => {
      if (inv.voided_at) return;
      const paid = inv.paid != null ? money(inv.paid) : (paidByInv[inv.id] || 0);
      const balance = Math.max(0, money(inv.amount) - paid);
      if (balance <= 0) return;
      const due = String(inv.due_date || today).slice(0, 10);
      if (due >= today) return;
      const rec = lateBy[inv.student_id] || { student_id: inv.student_id, amount: 0, invoices: 0, oldest: due, group: inv.group_name || '' };
      rec.amount += balance;
      rec.invoices += 1;
      if (due < rec.oldest) rec.oldest = due;
      if (!rec.group) rec.group = inv.group_name || '';
      lateBy[inv.student_id] = rec;
    });
    const latePayers = Object.keys(lateBy).map((sid) => {
      const rec = lateBy[sid];
      const st = (doc.students || []).find((x) => x.id === sid) || {};
      return { name: st.name || '', code: st.code || '', group: rec.group, amount: rec.amount,
        invoices: rec.invoices, days_late: daysBetween(rec.oldest, today), guardian_phone: st.guardian_phone || '' };
    }).sort((a, b) => b.days_late - a.days_late || b.amount - a.amount);

    // 3) the session block ran out
    const exhausted = [];
    (doc.enrollments || []).filter((e) => e.status !== 'dropped').forEach((en) => {
      const g = (doc.groups || []).find((x) => x.id === en.group_id);
      if (!g) return;
      const cycle = en.billing_cycle || g.billing_cycle || 'monthly';
      if (cycle === 'monthly') return;
      const bought = Number(en.sessions_bought || 0);
      if (!(bought > 0)) return;
      const start = String(en.block_started_at || en.start_date || today).slice(0, 10);
      const seen = {};
      (doc.attendanceRows || []).forEach((a) => {
        if (a.student_id !== en.student_id || a.group_name !== g.name || !a.status) return;
        const d = String(a.session_date || '').slice(0, 10);
        if (d < start) return;
        if (en.block_started_ts && a.created_at && String(a.created_at) < en.block_started_ts) return;
        seen[d] = 1;
      });
      const used = Object.keys(seen).length;
      const left = Math.max(0, bought - used);
      if (left > 0) return;
      const st = (doc.students || []).find((x) => x.id === en.student_id) || {};
      exhausted.push({ name: st.name || '', code: st.code || '', group: g.name || '',
        bought: bought, used: used, guardian_phone: st.guardian_phone || '' });
    });
    exhausted.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));

    return sendJson(res, 200, {
      from: from, to: today,
      absentees: absentees.slice(0, 40), late_payers: latePayers.slice(0, 40), exhausted: exhausted.slice(0, 40),
      totals: { absentees: absentees.length, late_payers: latePayers.length, exhausted: exhausted.length,
        late_amount: latePayers.reduce((a, r) => a + r.amount, 0) },
    });
  }

  /* ---- did the office call the guardian, and what came of it ---- */
  if (p.startsWith('/api/followups/') && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية متابعة أولياء الأمور.' });
    const rest = p.slice('/api/followups/'.length).split('/');
    const gid = dec(rest[0] || '');
    const sid = dec(rest[1] || '');
    const items = (doc.followups || []).filter((f) => f.group_id === gid && f.student_id === sid)
      .sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 10);
    return sendJson(res, 200, { items: items });
  }
  if (p === '/api/followups' && method === 'POST') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية تسجيل المتابعة.' });
    const gid = String(body.group_id || '');
    const sid = String(body.student_id || '');
    const result = String(body.result || '').trim();
    const RESULTS = ['answered', 'no_answer', 'promise', 'wrong_number'];
    if (!gid || !sid) return sendJson(res, 400, { error: 'اختار الطالب أولًا.' });
    if (RESULTS.indexOf(result) < 0) return sendJson(res, 400, { error: 'اختار نتيجة المتابعة.' });
    const st = (doc.students || []).find((x) => x.id === sid);
    if (!st) return sendJson(res, 404, { error: 'الطالب غير موجود.' });
    const item = {
      id: 'fu-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      group_id: gid, student_id: sid, result: result,
      note: String(body.note || '').trim().slice(0, 300),
      by: user.name || '', at: new Date().toISOString(),
    };
    doc.followups = doc.followups || [];
    doc.followups.unshift(item);
    doc.audit = doc.audit || [];
    doc.audit.unshift({ actor_name: user.name, action: 'متابعة ولي أمر — ' + st.name, entity_type: 'student',
      entity_id: sid, created_at: item.at, before_json: null, after_json: null });
    await store.saveCenter(center.id, doc);
    return sendJson(res, 200, { ok: true, item: item });
  }

  /* ---- new-student follow-up: leads, trials, who still has not enrolled ---- */
  if (p === '/api/leads' || /^\/api\/leads\/[^/]+(\/convert)?$/.test(p)) {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية متابعة الطلاب الجدد.' });
    const STATUS = ['new', 'contacted', 'trial', 'enrolled', 'lost'];
    const today = todayISO();
    doc.leads = doc.leads || [];
    const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
    const view = (l) => ({
      ...l,
      days_since_contact: l.last_contact ? days(String(l.last_contact).slice(0, 10), today) : null,
      overdue: !!(l.next_follow_up && String(l.next_follow_up).slice(0, 10) < today && l.status !== 'enrolled' && l.status !== 'lost'),
      due_today: !!(l.next_follow_up && String(l.next_follow_up).slice(0, 10) === today),
    });

    if (p === '/api/leads' && method === 'GET') {
      const list = doc.leads.map(view).sort((a, b) => {
        const rank = (x) => (x.status === 'enrolled' || x.status === 'lost' ? 2 : x.overdue ? 0 : 1);
        return rank(a) - rank(b) || String(a.next_follow_up || '9999').localeCompare(String(b.next_follow_up || '9999'));
      });
      const counts = {};
      STATUS.forEach((st) => { counts[st] = list.filter((l) => l.status === st).length; });
      return sendJson(res, 200, {
        leads: list, counts,
        overdue: list.filter((l) => l.overdue).length,
        due_today: list.filter((l) => l.due_today).length,
        waiting: list.filter((l) => l.status !== 'enrolled' && l.status !== 'lost').length,
        statuses: STATUS,
      });
    }

    if (p === '/api/leads' && method === 'POST') {
      const name = String(body.name || '').trim();
      const phone = String(body.phone || '').trim();
      if (name.length < 2) return sendJson(res, 400, { error: 'اكتب اسم الطالب.' });
      if (phone.replace(/\D/g, '').length < 8) return sendJson(res, 400, { error: 'اكتب رقم تليفون صحيح.' });
      const lead = {
        id: 'lead-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name, phone,
        guardian_name: String(body.guardian_name || '').trim(),
        source: String(body.source || 'call'),
        note: String(body.note || '').trim(),
        status: 'new',
        last_contact: today,
        next_follow_up: String(body.next_follow_up || ''),
        created_at: new Date().toISOString(),
        history: [{ at: new Date().toISOString(), text: 'اتسجل في المتابعة', by: user.name }],
      };
      doc.leads.unshift(lead);
      doc.audit = doc.audit || [];
      doc.audit.unshift({ actor_name: user.name, action: 'إضافة طالب جديد للمتابعة', entity_type: 'student', entity_id: lead.id, created_at: new Date().toISOString(), before_json: null, after_json: null });
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true, lead: view(lead) });
    }

    const mid = /^\/api\/leads\/([^/]+)/.exec(p);
    const lead = mid ? doc.leads.find((l) => l.id === mid[1]) : null;
    if (!lead) return sendJson(res, 404, { error: 'الطالب غير موجود في المتابعة.' });

    if (mid && p.endsWith('/convert') && method === 'POST') {
      if (lead.status === 'enrolled' && lead.student_id) return sendJson(res, 400, { error: 'الطالب ده اتسجل خلاص.' });
      const engine2 = createEngine(doc, user.id, makeHooks({ passwordChanged: [], doc }));
      let created;
      try {
        created = await engine2.api('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            name: lead.name,
            guardian_name: lead.guardian_name || 'ولي أمر ' + lead.name,
            guardian_phone: lead.phone,
            notes: lead.note || '',
            groups: [],
          }),
        });
      } catch (e) {
        return sendJson(res, 400, { error: (e && e.message) || 'تعذر إنشاء ملف الطالب.' });
      }
      lead.status = 'enrolled';
      lead.student_id = created.id;
      lead.student_code = created.code;
      lead.next_follow_up = '';
      lead.history = lead.history || [];
      lead.history.unshift({ at: new Date().toISOString(), text: 'اتحوّل لطالب بكود ' + created.code, by: user.name });
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true, student: { id: created.id, code: created.code, name: created.name }, lead: view(lead) });
    }

    if (method === 'POST') {
      const before = lead.status;
      if (body.status && STATUS.includes(body.status)) {
        lead.status = body.status;
        if (body.status !== before) {
          lead.history = lead.history || [];
          const label = { new: 'جديد', contacted: 'اتصلنا', trial: 'حضر تجريبي', enrolled: 'سجّل', lost: 'مش مهتم' };
          lead.history.unshift({ at: new Date().toISOString(), text: 'الحالة بقت: ' + label[body.status], by: user.name });
        }
      }
      if (typeof body.note === 'string' && body.note.trim() && body.note.trim() !== lead.note) {
        lead.note = body.note.trim();
        lead.history = lead.history || [];
        lead.history.unshift({ at: new Date().toISOString(), text: 'ملاحظة: ' + lead.note, by: user.name });
      }
      if (typeof body.next_follow_up === 'string') lead.next_follow_up = body.next_follow_up;
      if (body.touched) lead.last_contact = today;
      if (body.name) lead.name = String(body.name).trim();
      if (body.phone) lead.phone = String(body.phone).trim();
      lead.updated_at = new Date().toISOString();
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true, lead: view(lead) });
    }

    if (method === 'DELETE') {
      doc.leads = doc.leads.filter((l) => l.id !== lead.id);
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true });
    }
  }

  /* ---- today's sessions: who has attendance recorded and who does not ---- */
  if (p === '/api/today-sessions' && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض حصص اليوم.' });
    const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const today = todayISO();
    const parts = String(today).split('-');
    const dow = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))).getUTCDay();
    const dayName = AR_DAYS[dow];
    const mine = (g) => user.role !== 'teacher' || g.teacher_id === user.id;
    const nameOf = (id) => {
      const u = (doc.users || []).find((x) => x.id === id) || (doc.teachers || []).find((x) => x.id === id);
      return u ? u.name : '';
    };
    const mins = (t) => {
      const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
      return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    };
    const sessions = (doc.groups || [])
      .filter((g) => g.active !== 0 && mine(g))
      .filter((g) => (Array.isArray(g.weekdays) && g.weekdays.length ? g.weekdays : (g.weekday ? [g.weekday] : [])).includes(dayName))
      .map((g, i) => {
        const enrolled = (doc.enrollments || []).filter((e) => e.group_id === g.id && e.status !== 'dropped');
        const rows = ((doc.sessions || {})[g.id] || {})[today] || [];
        const recorded = rows.filter((r) => r.status).length;
        const legacy = (doc.attendanceRows || []).some((a) => a.group_name === g.name && a.session_date === today);
        const total = Math.max(rows.length, enrolled.length);
        const state = total === 0 ? 'empty' : legacy || recorded >= total ? 'closed' : recorded > 0 ? 'partial' : 'open';
        const doneDates = Object.keys((doc.sessions || {})[g.id] || {}).filter((d) => d <= today && (((doc.sessions || {})[g.id] || {})[d] || []).some((r) => r.status));
        const seq = doneDates.includes(today) ? doneDates.length : doneDates.length + 1;
        const start = mins(g.starts_at);
        const end = mins(g.ends_at);
        return {
          id: g.id,
          code: String(g.id).replace(/^grp-/, '').slice(-4).toUpperCase() + '-' + seq,
          number: seq,
          name: g.name,
          teacher: nameOf(g.teacher_id),
          starts_at: g.starts_at || '',
          ends_at: g.ends_at || '',
          duration: start != null && end != null && end > start ? end - start : null,
          students: total,
          recorded: recorded,
          absent: rows.filter((r) => r.status === 'absent').length,
          present: rows.filter((r) => r.status === 'present').length,
          state: state,
          open_index: i,
          date: today,
        };
      })
      .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
    return sendJson(res, 200, {
      date: today,
      day: dayName,
      sessions: sessions,
      open: sessions.filter((s) => s.state === 'open' || s.state === 'partial').length,
      closed: sessions.filter((s) => s.state === 'closed').length,
    });
  }

  /* ---- the TV screen link and its data ---- */
  if (p === '/api/tv-link' && method === 'POST') {
    if (user.role !== 'owner') return sendJson(res, 403, { error: 'لينك الشاشة للمالك بس.' });
    const kind = body.kind === 'top' ? 'top' : 'attendance';
    const token = await store.ensureTvLink(center.id, kind);
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return sendJson(res, 200, { token, kind, url: proto + '://' + host + '/tv/' + token });
  }
  if (p === '/api/tv-link/revoke' && method === 'POST') {
    if (user.role !== 'owner') return sendJson(res, 403, { error: 'لينك الشاشة للمالك بس.' });
    const kind = body.kind === 'top' ? 'top' : 'attendance';
    await store.revokeTvLinks(center.id, kind);
    const token = await store.ensureTvLink(center.id, kind);
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return sendJson(res, 200, { token, kind, url: proto + '://' + host + '/tv/' + token });
  }
  const tvFeed = /^\/api\/tv\/([^/]+)$/.exec(p);
  if (tvFeed && method === 'GET') {
    const link = await store.getTvLink(tvFeed[1]);
    if (!link) return sendJson(res, 404, { error: 'الشاشة مش موجودة.' });
    const c = await store.getCenterById(link.center_id);
    if (!c) return sendJson(res, 404, { error: 'السنتر مش موجود.' });
    return sendJson(res, 200, tvModel(c.data));
  }

  /* ---- notes and a call log on every student ---- */
  const noteMatch = /^\/api\/students\/([^/]+)\/notes$/.exec(p);
  if (noteMatch) {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية ملاحظات الطلاب.' });
    const st = (doc.students || []).find((x) => x.id === noteMatch[1]);
    if (!st) return sendJson(res, 404, { error: 'الطالب غير موجود.' });
    doc.student_notes = doc.student_notes || [];
    const mineNotes = doc.student_notes.filter((n) => n.student_id === st.id)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (method === 'GET') {
      const lastCall = mineNotes.filter((n) => n.kind === 'call')[0] || null;
      return sendJson(res, 200, { student: { id: st.id, name: st.name || '', code: st.code || '', guardian_name: st.guardian_name || '', guardian_phone: st.guardian_phone || '' },
        notes: mineNotes, last_call: lastCall,
        counts: { notes: mineNotes.filter((n) => n.kind === 'note').length, calls: mineNotes.filter((n) => n.kind === 'call').length } });
    }
    if (method === 'POST') {
      const kind = body.kind === 'call' ? 'call' : 'note';
      const text = String(body.text || '').trim();
      if (!text) return sendJson(res, 400, { error: 'اكتب الملاحظة أو نتيجة المكالمة.' });
      const about = /^\d{4}-\d{2}-\d{2}$/.test(String(body.about || '')) ? String(body.about) : null;
      const entry = { id: 'nt-' + Math.random().toString(36).slice(2, 10), student_id: st.id, kind, text,
        outcome: kind === 'call' ? String(body.outcome || '').trim() : '', next_follow_up: String(body.next_follow_up || '').slice(0, 10) || null,
        about, at: new Date().toISOString(), by: user.name || user.username || '' };
      doc.student_notes.push(entry);
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, entry);
    }
    if (method === 'DELETE') {
      const id = url.searchParams.get('id') || '';
      doc.student_notes = doc.student_notes.filter((n) => !(n.student_id === st.id && n.id === id));
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true });
    }
  }

  /* ---- multiple-choice exams that grade themselves ---- */
  if (p === '/api/exams' || /^\/api\/exams\/[^/]+(\/submit)?$/.test(p)) {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية إدارة الامتحانات.' });
    const groupOf = (id) => (doc.groups || []).find((g) => g.id === id) || {};
    const studentOf = (id) => (doc.students || []).find((x) => x.id === id) || {};
    const mine = (g) => user.role !== 'teacher' || g.teacher_id === user.id;
    doc.exams = doc.exams || [];
    const summary = (x) => ({ id: x.id, group_id: x.group_id, group_name: groupOf(x.group_id).name || '',
      title: x.title, month: x.month, questions: (x.questions || []).length, created_at: x.created_at });

    if (p === '/api/exams' && method === 'GET') {
      const gid = url.searchParams.get('group_id') || '';
      const list = doc.exams.filter((x) => (!gid || x.group_id === gid) && mine(groupOf(x.group_id))).map(summary);
      return sendJson(res, 200, { exams: list,
        groups: (doc.groups || []).filter((g) => g.active !== 0 && mine(g)).map((g) => ({ id: g.id, name: g.name })),
        students: (doc.students || []).filter((x) => x.status !== 'archived')
          .filter((x) => user.role !== 'teacher' || (doc.enrollments || []).some((e) => e.student_id === x.id
            && e.status !== 'dropped' && mine(groupOf(e.group_id))))
          .map((x) => ({ id: x.id, name: x.name, code: x.code })) });
    }

    if (p === '/api/exams' && method === 'POST') {
      const g = groupOf(body.group_id);
      if (!g.id) return sendJson(res, 400, { error: 'اختر المجموعة أولًا.' });
      if (!mine(g)) return sendJson(res, 403, { error: 'المجموعة دي مش بتاعتك.' });
      const title = String(body.title || '').trim();
      if (!title) return sendJson(res, 400, { error: 'اكتب اسم الامتحان.' });
      const month = String(body.month || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return sendJson(res, 400, { error: 'اختر شهر الامتحان.' });
      const raw = Array.isArray(body.questions) ? body.questions : [];
      const questions = [];
      for (const q of raw) {
        const text = String((q && q.text) || '').trim();
        const choices = (Array.isArray(q && q.choices) ? q.choices : []).map((c) => String(c == null ? '' : c).trim());
        const answer = Number(q && q.answer);
        if (!text) return sendJson(res, 400, { error: 'كل سؤال لازم يكون له نص.' });
        if (choices.length < 2) return sendJson(res, 400, { error: 'كل سؤال لازم يكون له اختيارين على الأقل.' });
        if (!(answer >= 1 && answer <= choices.length)) return sendJson(res, 400, { error: 'حدد الاختيار الصح لكل سؤال.' });
        questions.push({ text, choices, answer: answer - 1 });
      }
      if (!questions.length) return sendJson(res, 400, { error: 'ضيف سؤال واحد على الأقل.' });
      const exam = { id: 'exm-' + Math.random().toString(36).slice(2, 10), group_id: g.id, title, month,
        questions, created_at: new Date().toISOString(), created_by: user.name || user.username || '' };
      doc.exams.push(exam);
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, summary(exam));
    }

    const m = /^\/api\/exams\/([^/]+)(\/submit)?$/.exec(p);
    if (m) {
      const exam = doc.exams.find((x) => x.id === m[1]);
      if (!exam) return sendJson(res, 404, { error: 'الامتحان غير موجود.' });
      if (m[2] && method === 'POST') {
        const st = studentOf(body.student_id);
        if (!st.id) return sendJson(res, 400, { error: 'اختر الطالب أولًا.' });
        const answers = (Array.isArray(body.answers) ? body.answers : []).map((a) => (a === null || a === '' || a === undefined ? -1 : Number(a) - 1));
        let correct = 0;
        exam.questions.forEach((q, i) => { if (answers[i] === q.answer) correct += 1; });
        const max = exam.questions.length;
        doc.grades = doc.grades || [];
        const existing = doc.grades.find((x) => x.student_id === st.id && x.group_id === exam.group_id
          && x.exam_month === exam.month && x.exam_title === exam.title);
        if (existing) { existing.score = correct; existing.max_score = max; existing.entered_by_name = user.name || ''; }
        else doc.grades.push({ id: 'grd-' + Math.random().toString(36).slice(2, 10), student_id: st.id, group_id: exam.group_id,
          exam_month: exam.month, exam_title: exam.title, score: correct, max_score: max,
          entered_by_name: user.name || '', created_at: new Date().toISOString() });
        await store.saveCenter(center.id, doc);
        return sendJson(res, 200, { ok: true, student_id: st.id, student_name: st.name || '', correct, wrong: max - correct, max,
          percentage: max ? Math.round((correct * 1000) / max) / 10 : null, exam_title: exam.title, month: exam.month });
      }
      if (method === 'GET') {
        return sendJson(res, 200, Object.assign(summary(exam), {
          questions: exam.questions.map((q) => ({ text: q.text, choices: q.choices })) }));
      }
    }
  }

  /* ---- make-up and one-to-one sessions, booked with a time ---- */
  if (p === '/api/makeups' || /^\/api\/makeups\/[^/]+$/.test(p)) {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية إدارة حصص التعويض.' });
    const today = todayISO();
    const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
    const groupOf = (id) => (doc.groups || []).find((g) => g.id === id) || {};
    const studentOf = (id) => (doc.students || []).find((x) => x.id === id) || {};
    const activeEnr = (id) => (doc.enrollments || []).filter((e) => e.student_id === id && e.status !== 'dropped');
    const mine = (g) => user.role !== 'teacher' || g.teacher_id === user.id;
    doc.makeups = doc.makeups || [];
    const view = (m) => {
      const st = studentOf(m.student_id);
      const g = groupOf(m.group_id);
      const row = Object.assign({}, m, { student_name: st.name || '', student_code: st.code || '', group_name: g.name || '',
        guardian_phone: st.guardian_phone || '', is_today: m.date === today, past: String(m.date) < today });
      if (user.role === 'teacher') delete row.guardian_phone;
      return row;
    };

    if (p === '/api/makeups' && method === 'GET') {
      const all = doc.makeups.filter((m) => mine(groupOf(m.group_id))).map(view);
      const booked = all.filter((m) => m.status !== 'cancelled').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      const owedMap = {};
      (doc.attendanceRows || []).forEach((a) => {
        if (a.status !== 'absent') return;
        const d = String(a.session_date).slice(0, 10);
        if (d > today || days(d, today) > 21) return;
        const en = activeEnr(a.student_id).find((e) => (groupOf(e.group_id).name || '') === a.group_name);
        if (!en || !mine(groupOf(en.group_id))) return;
        const covered = doc.makeups.some((m) => m.student_id === a.student_id && m.group_id === en.group_id
          && m.absence_date === d && m.status !== 'cancelled');
        if (covered) return;
        const key = a.student_id + '|' + en.group_id;
        const row = owedMap[key] || (owedMap[key] = { student_id: a.student_id, group_id: en.group_id,
          group_name: a.group_name || '', absences: 0, last_absent: d, absence_date: d });
        row.absences += 1;
        if (d > row.absence_date) { row.absence_date = d; row.last_absent = d; }
      });
      const owed = Object.keys(owedMap).map((k) => {
        const r = owedMap[k];
        const st = studentOf(r.student_id);
        return Object.assign({ student_name: st.name || '', student_code: st.code || '', guardian_phone: st.guardian_phone || '' }, r);
      });
      return sendJson(res, 200, { date: today, booked, owed,
        students: (doc.students || []).filter((x) => x.status !== 'archived')
          .filter((x) => user.role !== 'teacher' || (doc.enrollments || []).some((e) => e.student_id === x.id
            && e.status !== 'dropped' && mine(groupOf(e.group_id))))
          .map((x) => ({ id: x.id, name: x.name, code: x.code })),
        groups: (doc.groups || []).filter((g) => g.active !== 0 && mine(g)).map((g) => ({ id: g.id, name: g.name })) });
    }

    if (p === '/api/makeups' && method === 'POST') {
      const st = studentOf(body.student_id);
      if (!st.id) return sendJson(res, 400, { error: 'اختر الطالب أولًا.' });
      const g = groupOf(body.group_id);
      if (!g.id) return sendJson(res, 400, { error: 'اختر المجموعة أولًا.' });
      if (!mine(g)) return sendJson(res, 403, { error: 'المجموعة دي مش بتاعتك.' });
      const date = String(body.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendJson(res, 400, { error: 'اختار تاريخ الحصة.' });
      const time = String(body.time || '').slice(0, 5);
      if (!/^\d{2}:\d{2}$/.test(time)) return sendJson(res, 400, { error: 'اختار وقت الحصة.' });
      const type = body.type === 'one_to_one' ? 'one_to_one' : 'makeup';
      const entry = { id: 'mku-' + Math.random().toString(36).slice(2, 10), student_id: st.id, group_id: g.id,
        type, date, time, duration_min: Math.max(15, Math.min(240, Number(body.duration_min || 60))),
        absence_date: String(body.absence_date || '').slice(0, 10) || null, note: String(body.note || '').trim(),
        status: 'booked', created_at: new Date().toISOString(), created_by: user.name || user.username || '' };
      doc.makeups.push(entry);
      doc.audit = doc.audit || [];
      doc.audit.unshift({ actor_name: entry.created_by, action: type === 'makeup' ? 'حجز حصة تعويض' : 'حجز حصة فردية',
        entity_type: 'makeup', entity_id: entry.id, created_at: entry.created_at, before_json: null, after_json: null });
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, view(entry));
    }

    const m = /^\/api\/makeups\/([^/]+)$/.exec(p);
    if (m && (method === 'PUT' || method === 'POST')) {
      const entry = doc.makeups.find((x) => x.id === m[1]);
      if (!entry) return sendJson(res, 404, { error: 'الحجز غير موجود.' });
      if (!mine(groupOf(entry.group_id))) return sendJson(res, 403, { error: 'الحجز ده مش بتاع مجموعاتك.' });
      const status = String(body.status || '');
      if (['done', 'cancelled', 'booked'].indexOf(status) < 0) return sendJson(res, 400, { error: 'حالة غير معروفة.' });
      entry.status = status;
      entry.updated_at = new Date().toISOString();
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, view(entry));
    }
    if (m && method === 'DELETE') {
      const gone = doc.makeups.find((x) => x.id === m[1]);
      if (gone && !mine(groupOf(gone.group_id))) return sendJson(res, 403, { error: 'الحجز ده مش بتاع مجموعاتك.' });
      doc.makeups = doc.makeups.filter((x) => x.id !== m[1]);
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true });
    }
  }

  /* ---- how each teacher's groups are actually doing ---- */
  if (p === '/api/teachers/performance' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'أداء المعلمين للمالك والسكرتارية بس.' });
    const today = todayISO();
    const days = Math.max(7, Math.min(180, Number(url.searchParams.get('days') || 30)));
    const since = new Date(new Date(today + 'T00:00:00Z').getTime() - days * 86400000).toISOString().slice(0, 10);
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
    const teachers = (doc.teachers || []).filter((t) => t && t.active !== 0);
    const rows = teachers.map((t) => {
      const groups = (doc.groups || []).filter((g) => g.teacher_id === t.id && g.active !== 0);
      const gids = groups.map((g) => g.id);
      const gnames = groups.map((g) => g.name);
      const students = (doc.enrollments || []).filter((e) => gids.includes(e.group_id) && e.status !== 'dropped');
      const att = (doc.attendanceRows || []).filter((a) => gnames.includes(a.group_name) && a.status && String(a.session_date).slice(0, 10) >= since);
      const attended = att.filter((a) => a.status === 'present' || a.status === 'late').length;
      const marks = (doc.grades || []).filter((g) => gids.includes(g.group_id));
      const gotMarks = marks.reduce((a, g) => a + Number(g.score || 0), 0);
      const maxMarks = marks.reduce((a, g) => a + Number(g.max_score || 0), 0);
      const invoices = (doc.invoices || []).filter((i) => !i.voided_at && (gnames.includes(i.group_name)
        || gids.includes((((doc.enrollments || []).find((e) => e.enrollment_id === i.enrollment_id) || {}).group_id))));
      const paidByInvoice = {};
      (doc.payments || []).forEach((pay) => {
        if (pay.voided_at || !pay.invoice_id) return;
        paidByInvoice[pay.invoice_id] = (paidByInvoice[pay.invoice_id] || 0) + Number(pay.amount || 0);
      });
      const billed = invoices.reduce((a, i) => a + Number(i.amount || 0), 0);
      const paid = invoices.reduce((a, i) => a + Number(i.paid != null ? i.paid : (paidByInvoice[i.id] || 0)), 0);
      return {
        teacher_id: t.id, name: t.name || '', subject: t.subject || '',
        groups: groups.length, students: students.length,
        attendance_pct: pct(attended, att.length), attendance_sessions: att.length,
        marks_pct: maxMarks ? Math.round((gotMarks * 1000) / maxMarks) / 10 : null, marks_count: marks.length,
        billed, paid, collection_pct: pct(paid, billed), unpaid: Math.max(0, billed - paid),
        center_percent: t.center_percent == null ? null : Number(t.center_percent),
      };
    }).filter((r) => r.groups > 0 || r.students > 0 || r.marks_count > 0 || r.billed > 0)
      .sort((a, b) => (b.students - a.students) || String(a.name).localeCompare(String(b.name), 'ar'));
    if (user.role === 'teacher') {
      return sendJson(res, 200, { days, since, teachers: rows.filter((r) => r.teacher_id === user.id) });
    }
    return sendJson(res, 200, { days, since, teachers: rows });
  }

  /* ---- the secretary's board: what needs a hand today ---- */
  if (p === '/api/today-board' && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض لوحة اليوم.' });
    const today = todayISO();
    const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
    const mine = (g) => user.role !== 'teacher' || g.teacher_id === user.id;
    const groupOf = (id) => (doc.groups || []).find((g) => g.id === id) || {};
    const studentOf = (id) => (doc.students || []).find((x) => x.id === id) || {};
    const activeEnr = (id) => (doc.enrollments || []).filter((e) => e.student_id === id && e.status !== 'dropped');

    const absences = (doc.attendanceRows || [])
      .filter((a) => a.session_date === today && a.status === 'absent')
      .map((a) => {
        const st = studentOf(a.student_id);
        const en = activeEnr(a.student_id).find((e) => (groupOf(e.group_id).name || '') === a.group_name) || {};
        return { student_id: a.student_id, code: st.code || '', name: st.name || '', group_id: en.group_id || '',
          group_name: a.group_name || '', guardian_name: st.guardian_name || '', guardian_phone: st.guardian_phone || '' };
      })
      .filter((r) => !r.group_id || mine(groupOf(r.group_id)))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));

    const paidByInv = {};
    (doc.payments || []).forEach((p) => {
      if (p.voided_at) return;
      paidByInv[p.invoice_id] = (paidByInv[p.invoice_id] || 0) + Number(p.amount || 0);
    });
    const owedBy = {};
    (doc.invoices || []).forEach((inv) => {
      if (inv.voided_at) return;
      const bal = Number(inv.amount || 0) - (paidByInv[inv.id] || 0);
      if (!(bal > 0)) return;
      const row = owedBy[inv.student_id] || (owedBy[inv.student_id] = { balance: 0, invoices: 0 });
      row.balance += bal;
      row.invoices += 1;
    });
    const dues = Object.keys(owedBy)
      .map((sid) => {
        const st = studentOf(sid);
        return { student_id: sid, code: st.code || '', name: st.name || '', guardian_phone: st.guardian_phone || '',
          balance: owedBy[sid].balance, invoices: owedBy[sid].invoices };
      })
      .filter((r) => {
        if (user.role !== 'teacher') return true;
        return activeEnr(r.student_id).some((e) => mine(groupOf(e.group_id)));
      })
      .sort((a, b) => b.balance - a.balance);

    // A make-up is owed for every absence in the last three weeks that has no
    // booked make-up session yet.
    const booked = {};
    (doc.makeups || []).forEach((m) => {
      if (m.status === 'cancelled') return;
      booked[m.student_id + '|' + m.group_id + '|' + m.absence_date] = 1;
    });
    const owedMakeup = {};
    (doc.attendanceRows || []).forEach((a) => {
      if (a.status !== 'absent') return;
      const d = String(a.session_date).slice(0, 10);
      if (d > today || days(d, today) > 21) return;
      const en = activeEnr(a.student_id).find((e) => (groupOf(e.group_id).name || '') === a.group_name);
      if (!en || !mine(groupOf(en.group_id))) return;
      if (booked[a.student_id + '|' + en.group_id + '|' + d]) return;
      const key = a.student_id + '|' + en.group_id;
      const row = owedMakeup[key] || (owedMakeup[key] = { student_id: a.student_id, group_id: en.group_id, group_name: a.group_name || '', absences: 0, last_absent: d });
      row.absences += 1;
      if (d > row.last_absent) row.last_absent = d;
    });
    const makeups = Object.keys(owedMakeup).map((k) => {
      const r = owedMakeup[k];
      const st = studentOf(r.student_id);
      return Object.assign({ code: st.code || '', name: st.name || '', guardian_phone: st.guardian_phone || '' }, r);
    }).sort((a, b) => b.absences - a.absences || String(b.last_absent).localeCompare(String(a.last_absent)));

    // Three absences in a row is a call home, not a statistic.
    const byStudentGroup = {};
    (doc.attendanceRows || []).forEach((a) => {
      if (!a.status) return;
      const key = a.student_id + '|' + a.group_name;
      (byStudentGroup[key] = byStudentGroup[key] || []).push(a);
    });
    const streaks = [];
    Object.keys(byStudentGroup).forEach((key) => {
      const list = byStudentGroup[key].slice().sort((a, b) => String(b.session_date).localeCompare(String(a.session_date)));
      let run = 0;
      for (const row of list) {
        if (row.status === 'absent') run += 1; else break;
      }
      if (run < 3) return;
      const first = list[0];
      const en = activeEnr(first.student_id).find((e) => (groupOf(e.group_id).name || '') === first.group_name);
      if (!en || !mine(groupOf(en.group_id))) return;
      const st = studentOf(first.student_id);
      streaks.push({ student_id: first.student_id, code: st.code || '', name: st.name || '',
        guardian_name: st.guardian_name || '', guardian_phone: st.guardian_phone || '',
        group_id: en.group_id, group_name: first.group_name || '', streak: run, last_absent: String(first.session_date).slice(0, 10) });
    });
    streaks.sort((a, b) => b.streak - a.streak || String(b.last_absent).localeCompare(String(a.last_absent)));

    // A call about a specific absence marks that absence as followed up.
    const followUps = {};
    (doc.student_notes || []).forEach((n) => {
      if (!n || n.kind !== 'call' || !n.about) return;
      const key = n.student_id + '|' + String(n.about).slice(0, 10);
      const seen = followUps[key];
      if (!seen || String(n.at || '') > String(seen.at || '')) followUps[key] = n;
    });
    const withFollowUp = (row, about) => Object.assign(row, {
      follow_up: followUps[row.student_id + '|' + String(about || '').slice(0, 10)] || null });
    absences.forEach((r) => withFollowUp(r, today));
    streaks.forEach((r) => withFollowUp(r, r.last_absent));
    makeups.forEach((r) => withFollowUp(r, r.last_absent));

    // A teacher sees his own groups only, and no money and no guardian numbers:
    // those belong to the office, not to the classroom screen.
    const noGuardian = (r) => { const o = Object.assign({}, r); delete o.guardian_phone; delete o.guardian_name; return o; };
    const hide = user.role === 'teacher';
    const outAbs = hide ? absences.map(noGuardian) : absences;
    const outDues = hide ? [] : dues;
    const outMake = hide ? makeups.map(noGuardian) : makeups;
    const outStreaks = hide ? streaks.map(noGuardian) : streaks;
    return sendJson(res, 200, { date: today, absences: outAbs, dues: outDues, makeups: outMake, streaks: outStreaks.slice(0, 20),
      counts: { absences: outAbs.length, dues: outDues.length, makeups: outMake.length, streaks: outStreaks.length,
        dues_total: Math.round(outDues.reduce((a, r) => a + r.balance, 0)) } });
  }

  /* ---- adding students straight into a group ---- */
  const gidMatch = /^\/api\/groups\/([^/]+)\/students(\/remove)?$/.exec(p);
  if ((gidMatch || /^\/api\/groups\/[^/]+\/candidates$/.test(p)) && (user.role === 'owner' || user.role === 'secretary')) {
    const gid = (gidMatch ? gidMatch[1] : p.split('/')[3]);
    const group = (doc.groups || []).find((g) => g.id === gid);
    if (!group) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });

    const daysOf = (g) => (Array.isArray(g.weekdays) && g.weekdays.length ? g.weekdays : (g.weekday ? [g.weekday] : []));
    const overlaps = (a, b) => {
      const share = daysOf(a).filter((d) => daysOf(b).includes(d));
      if (!share.length) return false;
      return String(a.starts_at || '') < String(b.ends_at || '') && String(b.starts_at || '') < String(a.ends_at || '');
    };
    const groupsOf = (sid) => (doc.enrollments || []).filter((e) => e.student_id === sid)
      .map((e) => (doc.groups || []).find((g) => g.id === e.group_id)).filter(Boolean);

    if (p.endsWith('/candidates') && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const digits = q.replace(/\D/g, '');
      const list = (doc.students || []).filter((s) => {
        if (!q) return true;
        const hay = `${s.name || ''} ${s.code || ''}`.toLowerCase();
        return hay.includes(q) || (digits.length >= 3 && String(s.guardian_phone || '').replace(/\D/g, '').includes(digits));
      }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar')).slice(0, 25).map((s) => {
        const mine = groupsOf(s.id);
        const clash = mine.find((g) => g.id !== group.id && overlaps(g, group));
        return {
          id: s.id, code: s.code, name: s.name, guardian_phone: s.guardian_phone || '',
          in_group: mine.some((g) => g.id === group.id),
          groups: mine.filter((g) => g.id !== group.id).map((g) => g.name),
          clash: clash ? clash.name : null,
        };
      });
      return sendJson(res, 200, { group: { id: group.id, name: group.name, fee: Number(group.default_fee || 0) }, students: list });
    }

    if (gidMatch && gidMatch[2] === '/remove' && method === 'POST') {
      const ids = Array.isArray(body.student_ids) ? body.student_ids : [];
      const removed = [];
      for (const sid of ids) {
        const before = (doc.enrollments || []).length;
        doc.enrollments = (doc.enrollments || []).filter((e) => !(e.student_id === sid && e.group_id === group.id));
        if (doc.enrollments.length < before) {
          const st = (doc.students || []).find((s) => s.id === sid) || {};
          removed.push({ id: sid, name: st.name || '', code: st.code || '' });
        }
      }
      if (removed.length) {
        doc.audit = doc.audit || [];
        doc.audit.unshift({ actor_name: user.name, action: `إزالة ${removed.length} طالب من ${group.name}`, entity_type: 'group', entity_id: group.id, created_at: new Date().toISOString(), before_json: null, after_json: null });
      }
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true, removed });
    }

    if (gidMatch && method === 'POST') {
      const ids = Array.isArray(body.student_ids) ? body.student_ids : [];
      if (!ids.length) return sendJson(res, 400, { error: 'مفيش طلاب مطلوب إضافتهم.' });
      const added = [];
      const skipped = [];
      const warnings = [];
      for (const sid of ids) {
        const st = (doc.students || []).find((s) => s.id === sid);
        if (!st) { skipped.push({ id: sid, name: '', code: '', reason: 'الطالب غير موجود' }); continue; }
        const already = (doc.enrollments || []).some((e) => e.student_id === sid && e.group_id === group.id);
        if (already) { skipped.push({ id: sid, name: st.name, code: st.code, reason: 'مشترك بالفعل في المجموعة' }); continue; }
        const clash = groupsOf(sid).find((g) => g.id !== group.id && overlaps(g, group));
        if (clash) warnings.push({ id: sid, name: st.name, code: st.code, reason: `في نفس الميعاد مع «${clash.name}»` });
        doc.enrollments.push({
          enrollment_id: newId('enr'), student_id: sid, group_id: group.id,
          fee: Number(body.fee != null ? body.fee : (group.default_fee || 0)), discount: 0,
          billing_cycle: group.billing_cycle || 'monthly', status: 'active',
          start_date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.start_date || '')) ? String(body.start_date) : todayISO(),
        });
        added.push({ id: sid, name: st.name, code: st.code });
      }
      if (added.length) {
        doc.audit = doc.audit || [];
        doc.audit.unshift({ actor_name: user.name, action: `إضافة ${added.length} طالب إلى ${group.name}`, entity_type: 'group', entity_id: group.id, created_at: new Date().toISOString(), before_json: null, after_json: null });
      }
      await store.saveCenter(center.id, doc);
      return sendJson(res, 200, { ok: true, added, skipped, warnings });
    }
  }

  /* ---- create a student from inside a group and enrol them in one step ---- */
  const newInGroup = /^\/api\/groups\/([^/]+)\/students\/new$/.exec(p);
  if (newInGroup && method === 'POST') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية التعديل هنا.' });
    const group = (doc.groups || []).find((g) => g.id === newInGroup[1]);
    if (!group) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    const name = String(body.name || '').trim();
    if (name.length < 2) return sendJson(res, 400, { error: 'اكتب اسم الطالب.' });
    const ctx = { passwordChanged: [], doc };
    const engine = createEngine(doc, session.user_id, makeHooks(ctx));
    let created;
    try {
      created = await engine.api('/api/students', {
        method: 'POST',
        body: JSON.stringify({
          name,
          guardian_name: String(body.guardian_name || '').trim() || 'غير مسجل',
          guardian_phone: String(body.guardian_phone || '').trim(),
          groups: [{ group_id: group.id, fee: Number(group.default_fee || 0), discount: 0, billing_cycle: group.billing_cycle || 'monthly' }],
        }),
      });
    } catch (err) {
      return sendJson(res, 400, { error: (err && err.message) || 'تعذر إضافة الطالب.' });
    }
    await store.saveCenter(center.id, doc);
    return sendJson(res, 200, { ok: true, student: { id: created.id, name: created.name, code: created.code } });
  }

  /* ---- report card: private link per student, opens without an account ---- */
  if (p === '/api/report-link' && method === 'POST') {
    const studentId = String(body.student_id || '');
    const student = (doc.students || []).find((s) => s.id === studentId);
    if (!student) return sendJson(res, 404, { error: 'الطالب غير موجود.' });
    if (user.role === 'teacher') {
      const mine = new Set((doc.groups || []).filter((g) => g.teacher_id === user.id).map((g) => g.id));
      const allowed = (doc.enrollments || []).some((e) => e.student_id === studentId && mine.has(e.group_id));
      if (!allowed) return sendJson(res, 403, { error: 'الطالب ده مش في مجموعاتك.' });
    } else if (user.role !== 'owner' && user.role !== 'secretary') {
      return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية الوصول إلى هذه الشاشة.' });
    }
    const token = await store.ensureReportLink(center.id, studentId);
    return sendJson(res, 200, { token, url: `${requestOrigin(req)}/r/${token}`, statementUrl: `${requestOrigin(req)}/s/${token}` });
  }
  if (p === '/api/report-link/revoke' && method === 'POST') {
    if (user.role !== 'owner' && user.role !== 'secretary') {
      return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية التعديل هنا.' });
    }
    const n = await store.revokeReportLinks(center.id, String(body.student_id || ''));
    return sendJson(res, 200, { ok: true, revoked: n });
  }

  /* ---- Excel export ---- */
  if (p.startsWith('/api/export/') && method === 'GET') {
    const kind = p.slice('/api/export/'.length);
    const manager = user.role === 'owner' || user.role === 'secretary';
    if (!manager && !(kind === 'attendance' && user.role === 'teacher')) {
      return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية التصدير.' });
    }
    const stamp = todayISO();
    if (kind === 'students') return sendXlsx(res, `الطلاب-${stamp}.xlsx`, toXlsxBuffer(studentsSheet(doc)));
    if (kind === 'invoices') return sendXlsx(res, `الفواتير-${stamp}.xlsx`, toXlsxBuffer(invoicesSheet(doc)));
    if (kind === 'payments') return sendXlsx(res, `المدفوعات-${stamp}.xlsx`, toXlsxBuffer(paymentsSheet(doc)));
    if (kind === 'attendance') {
      const myGroups = (doc.groups || []).filter((g) => user.role !== 'teacher' || g.teacher_id === user.id);
      const gid = url.searchParams.get('group_id') || (myGroups[0] && myGroups[0].id);
      if (!gid) return sendJson(res, 400, { error: 'مفيش مجموعات بعد.' });
      if (user.role === 'teacher') {
        const own = (doc.groups || []).find((g) => g.id === gid);
        if (!own || own.teacher_id !== user.id) return sendJson(res, 403, { error: 'تصدير الحضور لمجموعاتك بس.' });
      }
      const month = url.searchParams.get('month') || todayISO().slice(0, 7);
      return sendXlsx(res, `الحضور-${monthLabel(month)}.xlsx`, toXlsxBuffer(attendanceSheet(doc, gid, month)));
    }
    return sendJson(res, 404, { error: 'نوع التصدير غير معروف.' });
  }

  /* ---- Excel import ---- */
  if (p.startsWith('/api/import/') && method === 'POST') {
    if (user.role !== 'owner' && user.role !== 'secretary') {
      return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية الاستيراد.' });
    }
    const kind = p.slice('/api/import/'.length);
    if (!['students', 'invoices', 'payments', 'attendance'].includes(kind)) {
      return sendJson(res, 404, { error: 'نوع الاستيراد غير معروف.' });
    }
    const b64 = String(body.data_base64 || '').replace(/^data:[^,]*,/, '');
    if (!b64) return sendJson(res, 400, { error: 'ارفع ملف أولًا.' });
    let buf;
    try { buf = Buffer.from(b64, 'base64'); } catch (e) { return sendJson(res, 400, { error: 'الملف غير صالح.' }); }
    if (buf.length > 6 * 1024 * 1024) return sendJson(res, 413, { error: 'الملف كبير جدًا (الحد ٦ ميجا).' });
    let rows;
    try { rows = parseTable(buf); } catch (e) {
      return sendJson(res, 400, { error: 'تعذر قراءة الملف. اتأكد إنه Excel (.xlsx) أو CSV.' });
    }
    if (rows.length > 3000) return sendJson(res, 400, { error: 'الملف فيه أكتر من ٣٠٠٠ صف — قسمه لأكتر من ملف.' });

    const ctx = { passwordChanged: [], doc };
    const engine = createEngine(doc, session.user_id, makeHooks(ctx));
    const callApi = (path, method2, body2) => engine.api(path, {
      method: method2,
      body: method2 === 'GET' ? undefined : JSON.stringify(body2 || {}),
    });
    let out;
    try {
      out = await importTable({ kind, rows, doc, callApi });
    } catch (err) {
      return sendJson(res, 400, { error: (err && err.message) || 'تعذر الاستيراد.' });
    }
    try {
      await store.saveCenter(center.id, doc);
      await store.replaceLogins(center.id, doc.users || []);
    } catch (err) {
      console.error('import save failed', err);
      return sendJson(res, 500, { error: 'تمت القراءة بس تعذر الحفظ. جرّب تاني.' });
    }
    return sendJson(res, 200, out);
  }

  /* ---- read a sheet just to pull a column of codes/names out of it ---- */
  if ((p === '/api/preview-table' || p === '/api/import/students') && method === 'POST'
    && !takeToken('heavy|' + center.id, 5, 60 * 1000)) {
    return sendJson(res, 429, { error: 'طلبات كتير على الرفع. استنى دقيقة وجرب تاني.' });
  }

  if (p === '/api/preview-table' && method === 'POST') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية الاستيراد.' });
    const b64 = String(body.data_base64 || '').replace(/^data:[^,]*,/, '');
    if (!b64) return sendJson(res, 400, { error: 'ارفع ملف أولًا.' });
    let rows;
    try {
      rows = parseTable(Buffer.from(b64, 'base64'));
    } catch (e) {
      return sendJson(res, 400, { error: 'تعذر قراءة الملف. اتأكد إنه Excel أو CSV.' });
    }
    return sendJson(res, 200, { rows: rows.slice(0, 500) });
  }

  /* ---- WhatsApp outbox (dry until a centre adds its credentials) ---- */
  if (p === '/api/wa/log' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'سجل الواتساب للمالك والسكرتارية بس.' });
    const [rows, counts] = await Promise.all([store.waLog(center.id, 30), store.waCounts(center.id)]);
    const cfg = waConfig(doc.settings || {});
    return sendJson(res, 200, {
      rows: rows.map((r) => ({
        id: String(r.id), kind: r.kind, to_phone: r.to_phone, student_name: r.student_name,
        body: r.body, status: r.status, mode: r.mode, last_error: r.last_error, created_at: r.created_at,
      })),
      counts,
      ready: waReady(cfg),
      enabled: cfg.enabled,
      templates: Object.keys(WA_TEMPLATES).map((k) => ({
        key: k, title: WA_TEMPLATES[k].title, template: cfg.templates[k] || WA_TEMPLATES[k].template,
        category: WA_TEMPLATES[k].category, body: WA_TEMPLATES[k].body, params: WA_TEMPLATES[k].params,
      })),
    });
  }
  if (p === '/api/wa/test' && method === 'POST') {
    if (user.role !== 'owner') return sendJson(res, 403, { error: 'الإعدادات متاحة للمالك فقط.' });
    const phone = normalizePhone(body.phone);
    if (phone.length < 10) return sendJson(res, 400, { error: 'اكتب رقم موبايل صحيح بالكود الدولي.' });
    const vars = ['ولي الأمر', 'طالب تجريبي', 'مجموعة تجريبية', todayISO(), (doc.settings || {}).phone || '—'];
    const id = await store.enqueueWa({
      centerId: center.id, kind: 'absence', toPhone: phone, studentName: 'رسالة تجريبية',
      body: renderBody('absence', vars), payload: { vars },
    });
    return sendJson(res, 200, { ok: true, id: String(id), phone });
  }

  // Everything else runs through the app's own API logic, scoped to this centre.
  const ctx = { passwordChanged: [], doc };
  const engine = createEngine(doc, session.user_id, makeHooks(ctx));
  let result;
  try {
    result = await engine.api(p + url.search, {
      method,
      body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body || {}),
    });
  } catch (err) {
    const status = err && err.status ? err.status : 400;
    return sendJson(res, status, { error: (err && err.message) || 'حصل خطأ.' });
  }

  if (method !== 'GET' && method !== 'HEAD') {
    try {
      await store.saveCenter(center.id, doc);
      await store.replaceLogins(center.id, doc.users || []);
      // a password change ends every other session for that user
      for (const uid of new Set(ctx.passwordChanged)) {
        await store.deleteSessionsForUser(uid, uid === session.user_id ? session.token : null);
      }
      // disabling a user ends their open sessions immediately
      const statusHit = /^\/api\/users\/([^/]+)\/status$/.exec(p);
      if (statusHit && String(url.searchParams.get('active')) === '0') {
        await store.deleteSessionsForUser(statusHit[1], statusHit[1] === session.user_id ? session.token : null);
      }
      try {
        await enqueueForChange({ p, method, body, result, doc, centerId: center.id });
      } catch (err) {
        console.error('whatsapp enqueue failed', err && err.message);
      }
    } catch (err) {
      console.error('save failed', err);
      return sendJson(res, 500, { error: 'تعذر حفظ التغييرات. جرّب تاني.' });
    }
  }
  return sendJson(res, 200, result === undefined ? { ok: true } : result);
}


/* ------------------------------------------------------------------ admin */
// An admin session is a random token kept on the server, not a value derived
// from the password: the cookie cannot be recomputed by anyone who learns the
// credentials, and it dies when the password changes or the admin signs out.
const ADMIN_SESSION_HOURS = 8;
const adminFingerprint = () => createHmac('sha256', 'admin-fingerprint-v1')
  .update(`${process.env.PLATFORM_ADMIN_USER || ''}:${process.env.PLATFORM_ADMIN_PASSWORD || ''}`).digest('hex');
const adminTokenHash = (token) => createHmac('sha256', 'admin-session-v1').update(String(token || '')).digest('hex');
const adminCookieHeader = (req, token, maxAge) => [
  `sc_admin=${token}`,
  'Path=/',
  'HttpOnly',
  'SameSite=Lax',
  `Max-Age=${maxAge}`,
].concat(isHttps(req) ? ['Secure'] : []).join('; ');

const adminThrottleKey = (req) => 'admin|' + clientIp(req);

// Every way into /admin is counted in the same bucket: the login form and the
// Authorization: Basic shortcut. A wrong Basic header is a wrong password and
// must cost the same as a wrong form, or the panel is open to guessing.
async function adminAuth(req) {
  const wantUser = process.env.PLATFORM_ADMIN_USER || '';
  const wantPass = process.env.PLATFORM_ADMIN_PASSWORD || '';
  if (!wantUser || !wantPass) return 'disabled';
  const cookie = parseCookies(req).sc_admin;
  if (cookie && store && await store.adminSessionAlive(adminTokenHash(cookie), adminFingerprint())) return 'ok';
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Basic ')) return 'deny';
  const key = adminThrottleKey(req);
  if (lockedFor(key) > 0) return 'locked';
  const [u, ...rest] = Buffer.from(header.slice(6), 'base64').toString('utf8').split(':');
  if (u === wantUser && rest.join(':') === wantPass) {
    clearFailures(key);
    softUser.delete('admin');
    return 'ok';
  }
  noteFailure(key, req, 'admin');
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
  const state = await adminAuth(req);

  // a locked panel answers nothing until the window passes, whichever way the
  // credentials arrived
  const adminKey = adminThrottleKey(req);
  const held = lockedFor(adminKey);
  if (held > 0 && state !== 'ok') {
    res.writeHead(429, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end('<meta charset="utf-8"><p dir="rtl" style="font:18px sans-serif;padding:40px;text-align:center">محاولات دخول كتير. جرّب تاني بعد ' + held + ' دقيقة.</p>');
  }

  if (url.pathname === '/admin/logout' && (req.method === 'POST' || req.method === 'GET')) {
    const cookie = parseCookies(req).sc_admin;
    if (cookie) await store.adminSessionDrop(adminTokenHash(cookie));
    res.writeHead(302, { 'Set-Cookie': adminCookieHeader(req, '', 0), Location: '/admin' });
    return res.end();
  }

  if (url.pathname === '/admin/login' && req.method === 'POST') {
    const pause = softDelayMs(req, 'admin');
    if (pause > 0) await sleep(pause);
    const body = await readForm(req);
    const ok = String(body.username || '') === (process.env.PLATFORM_ADMIN_USER || '')
      && String(body.password || '') === (process.env.PLATFORM_ADMIN_PASSWORD || '');
    if (ok) {
      clearFailures(adminKey);
      softUser.delete('admin');
      const token = newSessionToken() + newSessionToken();
      await store.adminSessionCreate(adminTokenHash(token), adminFingerprint(),
        new Date(Date.now() + ADMIN_SESSION_HOURS * 3600 * 1000));
      res.writeHead(302, {
        'Set-Cookie': adminCookieHeader(req, token, ADMIN_SESSION_HOURS * 3600),
        Location: '/admin',
      });
      return res.end();
    }
    noteFailure(adminKey, req, 'admin');
    res.writeHead(302, { Location: '/admin' });
    return res.end();
  }

  if (state === 'disabled') {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<meta charset="utf-8"><p dir="rtl">لوحة إدارة النظام متوقفة: اضبط PLATFORM_ADMIN_USER و PLATFORM_ADMIN_PASSWORD.</p>');
  }
  if (state === 'deny') {
    // not signed in is a 401, not a 200 that happens to contain a form
    res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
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



  if (url.pathname === '/admin/reset-owner' && req.method === 'POST') {
    const body = await readForm(req);
    const centre = await store.getCenterById(String(body.center_id || ''));
    if (!centre) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><p dir="rtl">السنتر غير موجود.</p><p dir="rtl"><a href="/admin">رجوع</a></p>');
    }
    const doc = centre.data;
    const owner = (doc.users || []).find((u) => u.role === 'owner');
    if (!owner) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><p dir="rtl">مفيش حساب مالك في السنتر ده.</p><p dir="rtl"><a href="/admin">رجوع</a></p>');
    }
    const fresh = newPassword();
    owner.password_hash = hashPassword(fresh);
    await store.saveCenter(centre.id, doc);
    const killed = await store.deleteSessionsForUser(owner.id, null);
    // a fresh password should not stay locked out by earlier failed attempts
    const prefix = String(owner.username || '').toLowerCase() + '|';
    for (const key of [...loginAttempts.keys()]) {
      if (key.startsWith(prefix)) loginAttempts.delete(key);
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>باسورد جديد</title>
<style>body{font-family:system-ui,sans-serif;background:#0f1b2b;color:#eaf2fb;padding:28px;margin:0;line-height:1.9}
.box{background:#16263a;padding:22px;border-radius:14px;max-width:640px}
.pw{font-family:ui-monospace,monospace;font-size:22px;background:#0f1b2b;border:1px solid #2a3b52;border-radius:10px;padding:14px;text-align:center;letter-spacing:1px;direction:ltr;user-select:all}
a{color:#7fb6f5}</style>
<div class="box"><h2>تم تعيين باسورد جديد</h2>
<p>السنتر: <strong>${escapeHtml(centre.name)}</strong> (كود ${escapeHtml(centre.code)})</p>
<p>الحساب: <strong dir="ltr">${escapeHtml(owner.username)}</strong></p>
<p>الباسورد الجديد (بيظهر مرة واحدة، انسخه وابعته للعميل):</p>
<div class="pw">${escapeHtml(fresh)}</div>
<p>اتقفلت ${killed} جلسة مفتوحة للحساب ده. العميل يقدر يغيّر الباسورد بعد ما يدخل من: الرئيسية ← اختصارات العمل ← تغيير كلمة المرور.</p>
<p><a href="/admin">رجوع لإدارة السناتر</a></p></div></html>`);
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
    await store.setPlan(centerId, {
      plan: 'تجريبي',
      expiresAt: new Date(Date.now() + TRIAL_DAYS * 86400000).toISOString(),
      note: `${TRIAL_DAYS} يوم تجربة`,
    });
    res.writeHead(302, { Location: '/admin' });
    return res.end();
  }

  if (url.pathname === '/admin/rename' && req.method === 'POST') {
    const body = await readForm(req);
    const centerId = String(body.center_id || '');
    const name = String(body.name || '').trim();
    const center = centerId ? await store.getCenterById(centerId) : null;
    if (!center || name.length < 2) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><p dir="rtl">اسم السنتر قصير جدًا أو السنتر غير موجود.</p><p dir="rtl"><a href="/admin">رجوع</a></p>');
    }
    const doc = center.data || {};
    doc.me = doc.me || {};
    doc.me.center = doc.me.center || {};
    doc.me.center.name = name;
    doc.settings = Object.assign({}, doc.settings || {}, { center_name: name });
    await store.saveCenter(centerId, doc);
    res.writeHead(302, { Location: '/admin' });
    return res.end();
  }

  if (url.pathname === '/admin/backup-now' && req.method === 'POST') {
    if (state !== 'ok') { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('forbidden'); }
    try {
      const { runBackupOnce } = await import('./core/backup.mjs');
      const out = await runBackupOnce((m) => console.log('[backup] ' + m));
      return sendJson(res, 200, { ok: true, ...out });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e && e.message ? e.message : 'unknown' });
    }
  }

  if (url.pathname === '/admin/backup-status' && req.method === 'GET') {
    if (state !== 'ok') { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('forbidden'); }
    const token = process.env.BACKUP_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '';
    const repo = process.env.BACKUP_REPO || 'youssef-centers/center-system-backups';
    const branch = process.env.BACKUP_BRANCH || 'backups';
    const call = async (path) => {
      const r = await fetch('https://api.github.com' + path, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'center-system-backup' } });
      return { status: r.status, json: await r.json().catch(() => null), scopes: r.headers.get('x-oauth-scopes') };
    };
    try {
      const me = token ? await call('/user') : { status: 0, json: null };
      const owned = token ? await call('/user/repos?per_page=100&affiliation=owner') : { status: 0, json: null };
      const appRepo = token ? await call('/repos/youssef-centers/center-system') : { status: 0, json: null };
      const repoInfo = token ? await call(`/repos/${repo}`) : { status: 0, json: null };
      const ref = token ? await call(`/git/ref/heads/${branch}`) : { status: 0, json: null };
      const list = token ? await call(`/contents/backups?ref=${branch}`) : { status: 0, json: null };
      const files = Array.isArray(list.json) ? list.json.filter((f) => String(f.name).endsWith('.enc')) : [];
      const newest = files.slice().sort((a, b) => String(a.name).localeCompare(String(b.name))).pop() || null;
      return sendJson(res, 200, {
        env: { token_set: !!token, passphrase_set: !!process.env.BACKUP_PASSPHRASE, enabled: process.env.BACKUP_ENABLED || null, repo_override: process.env.BACKUP_REPO || null },
        repo, branch,
        repo_status: repoInfo.status,
        token_login: (me.json && me.json.login) || null,
        token_scopes: me.scopes || null,
        token_owned_repos_status: owned.status,
        token_owned_repos: Array.isArray(owned.json) ? owned.json.map((r) => (r.private ? 'private:' : 'public:') + r.full_name) : null,
        app_repo_status: appRepo.status,
        repo_private: repoInfo.json && typeof repoInfo.json.private === 'boolean' ? repoInfo.json.private : null,
        repo_default_branch: (repoInfo.json && repoInfo.json.default_branch) || null,
        branch_status: ref.status,
        backups_list_status: list.status,
        backup_files: files.length,
        newest: newest ? { name: newest.name, size: newest.size } : null,
      });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e && e.message ? e.message : 'unknown' });
    }
  }

  if (url.pathname === '/admin/backup-verify' && req.method === 'POST') {
    if (state !== 'ok') { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('forbidden'); }
    try {
      const { decryptBuffer } = await import('./core/backup.mjs');
      const token = process.env.BACKUP_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '';
      const repo = process.env.BACKUP_REPO || 'youssef-centers/center-system-backups';
      const branch = process.env.BACKUP_BRANCH || 'backups';
      const gh = async (path) => {
        const r = await fetch('https://api.github.com' + path, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'center-system-backup' } });
        return { status: r.status, json: await r.json().catch(() => null) };
      };
      const list = await gh(`/repos/${repo}/contents/backups?ref=${branch}`);
      if (list.status !== 200 || !Array.isArray(list.json) || !list.json.length) {
        return sendJson(res, 200, { ok: false, error: 'لا يوجد نسخ احتياطية في الفرع بعد.' });
      }
      const newest = list.json.filter((f) => f.name.endsWith('.enc')).sort((a, b) => a.name.localeCompare(b.name)).pop();
      const one = await gh(`/repos/${repo}/contents/backups/${newest.name}?ref=${branch}`);
      const buf = Buffer.from(String(one.json.content || '').replace(/\s/g, ''), 'base64');
      const dump = JSON.parse(decryptBuffer(buf, process.env.BACKUP_PASSPHRASE).toString('utf8'));
      const rows = Object.fromEntries(Object.entries(dump.tables).map(([k, v]) => [k, v.length]));
      return sendJson(res, 200, { ok: true, file: newest.name, size: buf.length, created_at: dump.created_at, rows, files_in_branch: list.json.length });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: 'فشل التحقق من النسخة: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  if (url.pathname === '/admin/plan' && req.method === 'POST') {
    const body = await readForm(req);
    const centerId = String(body.center_id || '');
    const choice = String(body.duration || '30');
    const center = centerId ? await store.getCenterById(centerId) : null;
    if (!center) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><p dir="rtl">السنتر غير موجود.</p><p dir="rtl"><a href="/admin">رجوع</a></p>');
    }
    if (choice === 'unlimited') {
      await store.setPlan(centerId, { plan: 'مفتوح', expiresAt: null, note: 'مفتوح' });
    } else if (choice === 'expire') {
      const current = await store.getPlan(centerId);
      await store.setPlan(centerId, {
        plan: (current && current.plan) || 'منتهي',
        expiresAt: new Date(Date.now() - 86400000).toISOString(),
        note: 'إيقاف يدوي',
      });
    } else {
      const days = Number(choice) || 30;
      const current = await store.getPlan(centerId);
      const currentMs = current && current.plan_expires_at ? new Date(current.plan_expires_at).getTime() : 0;
      // extending a plan that has not lapsed adds to what is left, not to today
      const base = currentMs > Date.now() ? currentMs : Date.now();
      const plan = days >= 365 ? 'سنوي' : days >= 90 ? '٣ شهور' : 'شهري';
      await store.setPlan(centerId, { plan, expiresAt: new Date(base + days * 86400000).toISOString(), note: `+${days} يوم` });
    }
    res.writeHead(302, { Location: '/admin' });
    return res.end();
  }

  const rows = await store.listCenters();
  const list = rows.map((r) => {
    const st = planState(r);
    const planCell = st.unlimited
      ? '<span class="ok">مفتوح</span>'
      : `<strong>${escapeHtml(st.plan)}</strong><div class="sub">${escapeHtml(String(st.expires_at).slice(0, 10))} · ${st.expired ? '<span class="bad">منتهي</span>' : escapeHtml(String(st.days_left)) + ' يوم'}</div>`;
    return `<tr><td>${escapeHtml(r.code)}</td>` +
      `<td><form method="post" action="/admin/rename" class="inline"><input type="text" name="name" value="${escapeHtml(r.name)}" required minlength="2" maxlength="60" style="width:170px;margin:0"><input type="hidden" name="center_id" value="${escapeHtml(r.id)}"><button type="submit" class="go">تغيير</button></form></td>` +
      `<td>${r.users}</td><td>${new Date(r.created_at).toISOString().slice(0, 10)}</td><td>${planCell}</td>` +
      `<td><form method="post" action="/admin/plan" class="inline"><input type="hidden" name="center_id" value="${escapeHtml(r.id)}">` +
      `<select name="duration"><option value="30">+30 يوم</option><option value="90">+3 شهور</option><option value="365">+سنة</option><option value="unlimited">مفتوح</option><option value="expire">إيقاف الآن</option></select>` +
      `<button type="submit" class="go">تطبيق</button></form></td>` +
      `<td><form method="post" action="/admin/reset-owner" onsubmit="return confirm('تعيين باسورد جديد لمالك السنتر ده؟')"><input type="hidden" name="center_id" value="${escapeHtml(r.id)}"><button type="submit" class="reset">باسورد جديد للمالك</button></form></td></tr>`;
  }).join('');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>إدارة السناتر</title>
<style>body{font-family:system-ui,sans-serif;background:#0f1b2b;color:#eaf2fb;padding:24px;margin:0}
h1{font-size:22px}table{border-collapse:collapse;width:100%;max-width:980px;margin:18px 0}
td,th{border-bottom:1px solid #2a3b52;padding:8px;text-align:right;font-size:14px;vertical-align:top}
form{background:#16263a;padding:16px;border-radius:12px;max-width:760px}
td form{background:none;padding:0;margin:0;border-radius:0}
form.inline{display:flex;gap:6px;align-items:center}
select{background:#0f1b2b;border:1px solid #2a3b52;color:#eaf2fb;padding:7px;border-radius:8px}
input{background:#0f1b2b;border:1px solid #2a3b52;color:#eaf2fb;padding:8px;border-radius:8px;margin:4px 0;width:100%}
button{background:#2f7bd6;color:#fff;border:0;padding:10px 18px;border-radius:8px;font-weight:700;margin-top:8px}
button.reset{background:#b4492b;padding:7px 12px;font-size:13px;margin:0}
button.go{background:#1f8a5b;padding:7px 12px;font-size:13px;margin:0}
.sub{font-size:12px;color:#93a8bf;margin-top:2px}
.ok{color:#5fd39b;font-weight:700}.bad{color:#ff8f7a;font-weight:700}
label{display:block;font-size:13px;margin-top:8px}</style>
<h1>السناتر على النظام (${rows.length})</h1>
<table><tr><th>الكود</th><th>الاسم (قابل للتعديل)</th><th>المستخدمين</th><th>تاريخ الإنشاء</th><th>الاشتراك</th><th>تجديد</th><th>إعادة تعيين</th></tr>${list || '<tr><td colspan="7">لا يوجد سناتر بعد</td></tr>'}</table>
<h2>إنشاء سنتر جديد</h2>
<form method="post" action="/admin/create">
<label>اسم السنتر<input name="center_name" required></label>
<label>اسم المالك<input name="owner_name" required></label>
<label>اسم المستخدم<input name="username" required dir="ltr"></label>
<label>كلمة المرور (٨ حروف على الأقل)<input name="password" required dir="ltr"></label>
<label>كود السنتر (اختياري)<input name="center_code" dir="ltr"></label>
<button type="submit">إنشاء</button></form>
<p style="font-size:13px;color:#93a8bf">السنتر الجديد بيبدأ بتجربة ${TRIAL_DAYS} يوم. لو الاشتراك خلص، السنتر بيتقفل عند الدخول وبياناته بتفضل زي ما هي، وأول ما تجدد بيفتح تاني.</p></html>`);
}

/* ------------------------------------------------------------------ static */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };

// Text assets are gzipped once and kept in memory: the app is a big CSS/JS pair
// and Egyptian mobile data is the constraint.
const gzipCache = new Map();
function compressed(file, data) {
  const hit = gzipCache.get(file);
  if (hit && hit.size === data.length) return hit.buf;
  const buf = gzipSync(data, { level: 9 });
  gzipCache.set(file, { size: data.length, buf });
  return buf;
}

async function serveStatic(req, res, url) {
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(file);
    const ext = path.extname(file);
    const type = TYPES[ext] || 'application/octet-stream';
    const compressible = /\.(html|css|js|json|svg|webmanifest)$/.test(ext);
    const acceptsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    const immutable = /\.(css|js|woff2)$/.test(ext);
    const headers = {
      'Content-Type': type,
      // the shell must never come from cache: it names the hashed asset files,
      // and a stale shell is how a phone kept showing an old build after a deploy
      'Cache-Control': ext === '.html' ? 'no-store, must-revalidate' : (immutable ? 'public, max-age=31536000, immutable' : 'no-cache'),
      Vary: 'Accept-Encoding',
    };
    if (compressible && acceptsGzip) {
      const buf = compressed(file, data);
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = buf.length;
      res.writeHead(200, headers);
      return res.end(buf);
    }
    headers['Content-Length'] = data.length;
    res.writeHead(200, headers);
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

/* ------------------------------------------------------- public report card */
async function serveReport(req, res, url) {
  const token = url.pathname.replace(/^\/r\//, '').replace(/\/+$/, '');
  const missing = (reason) => {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderReportMissing(reason));
  };
  if (!token) return missing();
  if (!store) {
    await Promise.race([storeReady, new Promise((r) => setTimeout(r, 8000))]);
    if (!store) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(renderReportMissing('الخدمة بتجهّز، جرّب تحديث الصفحة بعد لحظات.'));
    }
  }
  const link = await store.getReportLink(token);
  if (!link) return missing();
  const center = await store.getCenterById(link.center_id);
  if (!center) return missing();
  const model = reportModel(center.data, link.student_id, url.searchParams.get('month'));
  if (!model) return missing();
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(renderReportPage(model, { design: url.searchParams.get('design') || 'c' }));
}

/* ---- the centre's TV screen: who is at the top, and who is absent today ---- */
function tvModel(doc) {
  const today = todayISO();
  const studentOf = (id) => (doc.students || []).find((x) => x.id === id) || {};
  const groupOf = (id) => (doc.groups || []).find((g) => g.id === id) || {};
  const byStudent = {};
  (doc.grades || []).forEach((g) => {
    const max = Number(g.max_score || 0);
    if (!max) return;
    const row = byStudent[g.student_id] || (byStudent[g.student_id] = { got: 0, total: 0, exams: 0 });
    row.got += Number(g.score || 0);
    row.total += max;
    row.exams += 1;
  });
  const top = Object.keys(byStudent).map((sid) => {
    const r = byStudent[sid];
    const st = studentOf(sid);
    return { student_id: sid, name: st.name || '', code: st.code || '', grade: st.grade || '',
      exams: r.exams, pct: r.total ? Math.round((r.got * 1000) / r.total) / 10 : null };
  }).filter((r) => r.pct !== null).sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name, 'ar')).slice(0, 10);
  // A wall screen shows how many were absent, not who: names stay in the staff register.
  const absencesCount = (doc.attendanceRows || []).filter((a) => a.session_date === today && a.status === 'absent').length;
  const center = (doc.me && doc.me.center) || {};
  const attRows = (doc.attendanceRows || []).filter((a) => a.session_date === today && a.status);
  const here = attRows.filter((a) => a.status === 'present' || a.status === 'late').length;
  const d = new Date(today + 'T00:00:00Z');
  const dateLabel = isNaN(d.getTime()) ? today
    : d.toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { center_name: center.name || 'السنتر', date: today, date_label: dateLabel, top, absences_count: absencesCount,
    attendance_pct: attRows.length ? Math.round((here * 1000) / attRows.length) / 10 : null };
}

function renderTvPage(model) {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const topRows = model.top.map((t, i) => '<tr><td class="rk">' + (i + 1) + '</td><td class="nm">' + esc(t.name) +
    '<div class="sm">' + esc(t.code) + (t.grade ? ' · ' + esc(t.grade) : '') + '</div></td><td class="pc"><span dir="ltr">' + t.pct + '%</span></td></tr>').join('');
  const absent = Number(model.absences_count || 0);
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="60">
<title>${esc(model.center_name)} — شاشة السنتر</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b1c2e;color:#eaf2fb;font-family:'Cairo','Tajawal',system-ui,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;padding:22px 34px;border-bottom:2px solid #1d3a58}
header h1{margin:0;font-size:30px}header .d{font-size:18px;color:#9fb6cd}
main{display:grid;grid-template-columns:1.15fr .85fr;gap:26px;padding:26px 34px}
section{background:#122942;border-radius:18px;padding:20px 22px}
h2{margin:0 0 14px;font-size:24px;color:#ffd166}
table{width:100%;border-collapse:collapse}td{padding:12px 6px;border-bottom:1px solid #1d3a58;font-size:22px}
tr:last-child td{border-bottom:0}.rk{width:52px;color:#ffd166;font-weight:700;font-size:26px}
.nm{font-weight:700}.sm{display:block;font-size:15px;color:#9fb6cd;font-weight:400}
.pc{text-align:left;font-weight:700;color:#7ee0a3;font-size:24px}
ul{list-style:none;margin:0;padding:0}li{display:flex;justify-content:space-between;gap:12px;padding:13px 6px;border-bottom:1px solid #1d3a58;font-size:22px}
li:last-child{border-bottom:0}li strong{font-weight:700}
.empty{color:#9fb6cd;font-size:20px}
.big{margin:6px 0 4px;font-size:96px;font-weight:800;line-height:1;color:#ff8f8f;text-align:center}
.big.ok{color:#7ee0a3}
footer{padding:14px 34px;color:#7f97ae;font-size:15px;display:flex;justify-content:space-between}
</style></head><body>
<header><h1>${esc(model.center_name)}</h1><div class="d">${esc(model.date_label || model.date)}${model.attendance_pct === null ? '' : ' · حضور النهاردة <span dir="ltr">' + model.attendance_pct + '%</span>'}</div></header>
<main>
<section><h2>أوائل الطلبة</h2>${topRows ? '<table>' + topRows + '</table>' : '<p class="empty">مفيش درجات مسجلة لسه.</p>'}</section>
<section><h2>غياب النهاردة</h2>${absent ? '<p class="big">' + absent + '</p><p class="empty">' + (absent === 1 ? 'طالب غايب النهاردة' : 'طلبة غايبين النهاردة') + '</p>' : '<p class="big ok">0</p><p class="empty">مفيش غياب متسجل النهاردة</p>'}</section>
</main>
<footer><span>بيتحدث لوحده كل دقيقة</span><span>شاشة السنتر</span></footer>
</body></html>`;
}

function renderTvTopPage(model) {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rows = model.top.map((t, i) => '<tr><td class="rk">' + (i + 1) + '</td><td class="nm">' + esc(t.name) +
    (t.grade ? '<div class="sm">' + esc(t.grade) + '</div>' : '') + '</td><td class="pc"><span dir="ltr">' + t.pct + '%</span></td></tr>').join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="60">
<title>${esc(model.center_name)} — شاشة الأوائل</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b1c2e;color:#eaf2fb;font-family:'Cairo','Tajawal',system-ui,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;padding:24px 40px;border-bottom:2px solid #1d3a58}
header h1{margin:0;font-size:34px}header .d{font-size:19px;color:#9fb6cd}
main{padding:26px 40px}
section{background:#122942;border-radius:18px;padding:22px 26px}
h2{margin:0 0 16px;font-size:28px;color:#ffd166}
table{width:100%;border-collapse:collapse}td{padding:14px 8px;border-bottom:1px solid #1d3a58;font-size:28px}
tr:last-child td{border-bottom:0}.rk{width:70px;color:#ffd166;font-weight:800;font-size:32px}
.nm{font-weight:700}.sm{display:block;font-size:17px;color:#9fb6cd;font-weight:400}
.pc{text-align:left;font-weight:800;color:#7ee0a3;font-size:30px}
.empty{color:#9fb6cd;font-size:22px}
footer{padding:16px 40px;color:#7f97ae;font-size:15px;display:flex;justify-content:space-between}
</style></head><body>
<header><h1>${esc(model.center_name)}</h1><div class="d">أوائل الطلبة · ${esc(model.date_label || model.date)}</div></header>
<main><section><h2>أوائل الطلبة</h2>${rows ? '<table>' + rows + '</table>' : '<p class="empty">مفيش درجات مسجلة لسه.</p>'}</section></main>
<footer><span>بيتحدث لوحده كل دقيقة</span><span>شاشة الأوائل</span></footer>
</body></html>`;
}

async function serveTv(req, res, url) {
  const token = url.pathname.replace(/^\/tv\//, '').replace(/\/+$/, '');
  const fail = (code, msg) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('<!doctype html><meta charset="utf-8"><p style="font:20px sans-serif;padding:40px;text-align:center">' + msg + '</p>'); };
  if (!token) return fail(404, 'اللينك ناقص.');
  if (!store) {
    await Promise.race([storeReady, new Promise((r) => setTimeout(r, 8000))]);
    if (!store) return fail(503, 'الخدمة بتجهّز، حدّث الصفحة بعد لحظات.');
  }
  const link = await store.getTvLink(token);
  if (!link) return fail(404, 'الشاشة مش موجودة.');
  const center = await store.getCenterById(link.center_id);
  if (!center) return fail(404, 'السنتر مش موجود.');
  const model = tvModel(center.data);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  res.end(link.kind === 'top' ? renderTvTopPage(model) : renderTvPage(model));
}

async function serveStatement(req, res, url) {
  const token = url.pathname.replace(/^\/s\//, '').replace(/\/+$/, '');
  const missing = (reason) => {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderStatementMissing(reason));
  };
  if (!token) return missing();
  if (!store) {
    await Promise.race([storeReady, new Promise((r) => setTimeout(r, 8000))]);
    if (!store) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(renderStatementMissing('الخدمة بتجهّز، جرّب تحديث الصفحة بعد لحظات.'));
    }
  }
  const link = await store.getReportLink(token);
  if (!link) return missing();
  const center = await store.getCenterById(link.center_id);
  if (!center) return missing();
  const model = statementModel(center.data, link.student_id);
  if (!model) return missing();
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(renderStatementPage(model));
}

/* ------------------------------------------------- per-centre app manifest */
let baseManifest = null;
async function manifestBase() {
  if (baseManifest) return baseManifest;
  try {
    baseManifest = JSON.parse(await readFile(path.join(PUBLIC_DIR, 'manifest-base.json'), 'utf8'));
  } catch (e) { /* fall through to the default */ }
  if (!baseManifest) {
    baseManifest = { name: 'نظام إدارة السنتر', short_name: 'السنتر', display: 'standalone', dir: 'rtl', lang: 'ar', icons: [] };
  }
  return baseManifest;
}

async function serveManifest(req, res) {
  const base = await manifestBase();
  const out = Object.assign({}, base);
  let name = 'نظام إدارة السنتر';
  let color = out.theme_color || '#102b46';
  try {
    const token = parseCookies(req)[COOKIE];
    if (store && token) {
      const session = await store.getSession(token);
      if (session) {
        const center = await store.getCenterById(session.center_id);
        const settings = (center && center.data && center.data.settings) || {};
        name = settings.center_name || (center && center.name) || name;
        color = settings.color || color;
        if (settings.logo) {
          out.icons = [{ src: settings.logo, sizes: '512x512', type: 'image/png', purpose: 'any' }];
        }
      }
    }
  } catch (e) { /* keep the default name */ }
  out.name = `${name} — إدارة السنتر`;
  const short = String(name).trim();
  out.short_name = short.length <= 12 ? short : (short.slice(0, 12).replace(/\s+\S*$/, '') || short.slice(0, 12));
  out.theme_color = color;
  out.start_url = '/';
  out.scope = '/';
  out.dir = 'rtl';
  out.lang = 'ar';
  out.display = 'standalone';
  res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(out));
}

/* ----------------------------------------------------- whatsapp outbox worker */
let waBusy = false;
async function waTick() {
  if (!store || waBusy) return;
  waBusy = true;
  try {
    const rows = await store.takeWa(15);
    for (const row of rows) {
      const center = await store.getCenterById(row.center_id).catch(() => null);
      if (!center) {
        await store.finishWa(row.id, { status: 'failed', error: 'السنتر غير موجود' });
        continue;
      }
      const cfg = waConfig((center.data && center.data.settings) || {});
      if (!waReady(cfg)) {
        await store.finishWa(row.id, { status: 'dry', mode: 'dry' });
        continue;
      }
      const vars = (row.payload && row.payload.vars) || [];
      const sent = await sendTemplate(cfg, { to: row.to_phone, kind: row.kind, vars });
      await store.finishWa(row.id, sent.ok
        ? { status: 'sent', mode: 'live' }
        : { status: 'failed', mode: 'live', error: sent.error });
    }
  } catch (err) {
    console.error('whatsapp worker', err && err.message);
  } finally {
    waBusy = false;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    // Headers every response carries. script-src stays 'self' on purpose: the
    // app ships no inline script, so allowing inline would only weaken it.
    // style-src needs 'unsafe-inline': the app sets ~100 style attributes and
    // the report card, the statement and the TV screens are standalone pages
    // with a <style> block. img/manifest allow data: for the icons and the
    // manifest the app rebuilds when a centre sets a logo or colour.
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'self'",
      "form-action 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "manifest-src 'self' data:",
      "media-src 'self' data: blob:",
      "connect-src 'self'",
    ].join('; '));
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return await handleAdmin(req, res, url);
    if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true, db: !!store, build: BUILD });
    if (url.pathname === '/manifest.webmanifest') return await serveManifest(req, res);
    if (url.pathname.startsWith('/r/')) return await serveReport(req, res, url);
    if (url.pathname.startsWith('/s/')) return await serveStatement(req, res, url);
    if (url.pathname.startsWith('/tv/')) return await serveTv(req, res, url);
    return await serveStatic(req, res, url);
  } catch (err) {
    const status = err && err.status ? Number(err.status) : 500;
    if (status === 413) {
      if (!res.headersSent) sendJson(res, 413, { error: 'الملف كبير عن الحد المسموح.' });
      else res.end();
      return;
    }
    console.error('request failed', err);
    if (!res.headersSent) sendJson(res, status >= 400 && status < 600 ? status : 500, { error: 'حصل خطأ في السيرفر.' });
    else res.end();
  }
});

// Nightly encrypted backup: does nothing unless BACKUP_ENABLED=1 and the
// passphrase + token are present. Never throws into the request path.
try {
  const { startBackupSchedule } = await import('./core/backup.mjs');
  startBackupSchedule((m) => console.log('[backup] ' + m));
} catch (e) {
  console.log('[backup] not started: ' + (e && e.message ? e.message : 'unknown'));
}

server.listen(PORT, () => {
  console.log(`centre system on http://localhost:${PORT}`);
  setInterval(waTick, 45000).unref();
});

const shutdown = async () => { server.close(); if (store) await store.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
