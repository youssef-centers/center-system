// Security checks against a LOCAL copy of the server. Throwaway centre only.
const BASE = process.env.TEST_BASE || 'http://localhost:3099';
const STAMP = Date.now().toString(36).slice(-5);
const PW = 'Test!' + STAMP + 'aZ9';
const REAL = '203.0.113.7';           // the address the platform would append
const other = (n) => `198.51.100.${n}`;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  cond ? pass++ : fail++;
};

function client() {
  let cookie = '';
  return {
    get cookie() { return cookie; },
    async call(path, { method = 'GET', body, xff, form } = {}) {
      const headers = {};
      if (cookie) headers.Cookie = cookie;
      if (xff) headers['X-Forwarded-For'] = xff;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (form !== undefined) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      const res = await fetch(BASE + path, {
        method, headers, redirect: 'manual',
        body: form !== undefined ? form : (body === undefined ? undefined : JSON.stringify(body)),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch (e) { data = text; }
      return { status: res.status, data, headers: res.headers };
    },
  };
}

const t0 = Date.now();
// ---- throwaway centre ----
const owner = client();
const reg = await owner.call('/api/auth/register-center', {
  method: 'POST', xff: `${other(1)}, ${REAL}`,
  body: { center_name: 'SEC TEST C', owner_name: 'مراجعة', username: 'secownc' + STAMP, password: PW },
});
ok('throwaway centre created', reg.status === 200, 'status ' + reg.status + ' ' + JSON.stringify(reg.data).slice(0, 120));
const code = reg.data && reg.data.center && reg.data.center.center_code;
const centerId = reg.data && reg.data.center && reg.data.center.id;

const sec = await owner.call('/api/users', { method: 'POST', body: { name: 'سكرتارية', username: 'secsec' + STAMP, role: 'secretary', password: PW, subject: '' } });
ok('secretary created', sec.status === 200, 'status ' + sec.status);
const secId = sec.data && sec.data.id;

// ---- 2. a disabled user must lose their session ----
const s = client();
const sLogin = await s.call('/api/auth/login', { method: 'POST', xff: `${other(2)}, ${REAL}`, body: { username: 'secsec' + STAMP, password: PW, center_code: code } });
ok('secretary signed in', sLogin.status === 200, 'status ' + sLogin.status);
for (const path of ['/api/auth/me', '/api/groups', '/api/wallet']) {
  const r = await s.call(path, { xff: `${other(2)}, ${REAL}` });
  ok('before disable ' + path + ' works', r.status === 200, 'status ' + r.status);
}
const off = await owner.call(`/api/users/${secId}/status?active=0`, { method: 'PATCH', xff: `${other(1)}, ${REAL}` });
ok('owner disabled the secretary', off.status === 200, 'status ' + off.status);
for (const path of ['/api/auth/me', '/api/groups', '/api/wallet']) {
  const r = await s.call(path, { xff: `${other(2)}, ${REAL}` });
  ok('after disable ' + path + ' rejected', r.status === 401, 'status ' + r.status + ' ' + JSON.stringify(r.data).slice(0, 80));
}
const relog = await client().call('/api/auth/login', { method: 'POST', xff: `${other(2)}, ${REAL}`, body: { username: 'secsec' + STAMP, password: PW, center_code: code } });
ok('disabled user cannot sign in again', relog.status === 403, 'status ' + relog.status);

// ---- 1. throttling ----
const bad = (u, xff, pw = 'wrong-password-1') => client().call('/api/auth/login', { method: 'POST', xff, body: { username: u, password: pw, center_code: code } });

// a) same address, same username: locked on the 9th
let last = 0;
for (let i = 0; i < 8; i++) last = (await bad('secsec' + STAMP, `${other(3)}, ${REAL}`)).status;
const ninth = await bad('secsec' + STAMP, `${other(3)}, ${REAL}`);
ok('8 bad passwords then 429', last === 400 && ninth.status === 429, `8th=${last} 9th=${ninth.status}`);

// b) rotating the header's first value must not help: the last hop is what counts
const fresh = 'secownc' + STAMP;
let rotated = 0, firstRotated = 0;
for (let i = 0; i < 15; i++) {
  const r = await bad(fresh, `10.0.0.${i + 1}, ${REAL}`);
  if (i === 0) firstRotated = r.status;
  rotated = r.status;
}
ok('rotating X-Forwarded-For still hits 429', firstRotated === 400 && rotated === 429, `1st=${firstRotated} 15th=${rotated}`);

// c) a correct password from a different address still works after many failures on that username
const victim = 'secsec2' + STAMP;
const mk = await owner.call('/api/users', { method: 'POST', body: { name: 'حساب تاني', username: victim, role: 'teacher', password: PW, subject: '' } });
ok('second throwaway user created', mk.status === 200, 'status ' + mk.status);
for (let i = 0; i < 6; i++) await bad(victim, `${other(10 + i)}, ${REAL}`);
const started = Date.now();
const goodFromNewIp = await client().call('/api/auth/login', { method: 'POST', xff: `${other(40)}, ${REAL}`, body: { username: victim, password: PW, center_code: code } });
const took = Date.now() - started;
ok('correct password from another address still gets in', goodFromNewIp.status === 200, `status ${goodFromNewIp.status} after ${took}ms`);
ok('and it was slowed down, not blocked', took >= 250, took + 'ms');

// d) one user's failures must not block another user on the same address (NAT)
const natIp = `${other(60)}, ${REAL}`;
for (let i = 0; i < 8; i++) await bad('nosuchuser' + STAMP, natIp);
const natUser = 'secsec3' + STAMP;
await owner.call('/api/users', { method: 'POST', body: { name: 'حساب تالت', username: natUser, role: 'teacher', password: PW, subject: '' } });
const natLogin = await client().call('/api/auth/login', { method: 'POST', xff: natIp, body: { username: natUser, password: PW, center_code: code } });
ok('a different user on the same address is not blocked', natLogin.status === 200, 'status ' + natLogin.status);

// ---- 4. /admin/login throttle ----
let adminLast = 0;
for (let i = 0; i < 12; i++) {
  const r = await client().call('/admin/login', { method: 'POST', xff: `${other(70)}, ${REAL}`, form: 'username=nope&password=nope' });
  adminLast = r.status;
}
ok('/admin/login throttles after repeated failures', adminLast === 429, '12th=' + adminLast);

// ---- 5. headers ----
for (const path of ['/', '/app.js', '/healthz', '/r/nope', '/tv/nope', '/manifest.webmanifest', '/admin']) {
  const r = await fetch(BASE + path);
  const csp = r.headers.get('content-security-policy') || '';
  const good = csp.includes("script-src 'self'") && csp.includes("style-src 'self' 'unsafe-inline'")
    && csp.includes('img-src') && csp.includes('data:') && csp.includes("frame-ancestors 'self'")
    && r.headers.get('x-content-type-options') === 'nosniff'
    && !!r.headers.get('strict-transport-security')
    && !!r.headers.get('x-frame-options');
  ok('headers on ' + path, good, `csp=${csp.slice(0, 40)}... nosniff=${r.headers.get('x-content-type-options')}`);
}

console.log(`\n${pass} passed, ${fail} failed in ${Math.round((Date.now() - t0) / 1000)}s`);
console.log(JSON.stringify({ centerId, code, stamp: STAMP }));
