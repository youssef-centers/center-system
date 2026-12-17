// Local test for the three hardening features:
// 1) admin reset of an owner password, 2) password change kills other sessions, 3) login throttling.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const PORT = Number(process.env.TEST_PORT || 8125);
const BASE = `http://127.0.0.1:${PORT}`;
const PGDIR = '/tmp/cs-hard-pg';

function client() {
  let cookie = '';
  return {
    get cookie() { return cookie; },
    async call(path, { method = 'GET', body, raw = false, headers = {} } = {}) {
      const type = raw ? 'application/x-www-form-urlencoded' : 'application/json';
      const res = await fetch(BASE + path, {
        method,
        headers: { 'Content-Type': type, ...(cookie ? { Cookie: cookie } : {}), ...headers },
        redirect: raw ? 'manual' : 'follow',
        body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch (e) { data = text; }
      return { status: res.status, data };
    },
  };
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300) });
  if (!ok) throw new Error('FAILED: ' + name + ' :: ' + JSON.stringify(detail).slice(0, 400));
}

rmSync(PGDIR, { recursive: true, force: true });
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT), PGLITE_DIR: PGDIR, PLATFORM_ADMIN_USER: 'root', PLATFORM_ADMIN_PASSWORD: 'RootPass123!' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => { log += d.toString(); });
child.stderr.on('data', (d) => { log += d.toString(); });

try {
  const deadline = Date.now() + 60000;
  for (;;) {
    try { const r = await fetch(BASE + '/healthz'); if (r.ok) break; } catch (e) {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 300));
  }

  /* ---------- setup ---------- */
  const owner = client();
  const reg = await owner.call('/api/auth/register-center', { method: 'POST', body: { center_name: 'سنتر اختبار', owner_name: 'مالك', username: 'owner1', password: 'OwnerPass123!' } });
  check('register centre', reg.status === 200, reg);
  const code = reg.data.center.center_code;

  const phone = client();
  const phoneLogin = await phone.call('/api/auth/login', { method: 'POST', body: { username: 'owner1', password: 'OwnerPass123!' } });
  check('second device logs in', phoneLogin.status === 200, phoneLogin);

  /* ---------- 2. password change kills the other session ---------- */
  const changed = await owner.call('/api/auth/change-password', { method: 'POST', body: { current_password: 'OwnerPass123!', new_password: 'NewOwnerPass456!', confirm_password: 'NewOwnerPass456!' } });
  check('change password works', changed.status === 200, changed);
  const ownerStill = await owner.call('/api/auth/me');
  check('the device that changed it stays logged in', ownerStill.status === 200, ownerStill);
  const phoneDead = await phone.call('/api/auth/me');
  check('the other device is logged out', phoneDead.status === 401, phoneDead);

  /* ---------- 1. admin reset ---------- */
  const admin = client();
  const adminLogin = await admin.call('/admin/login', { method: 'POST', body: 'username=root&password=RootPass123!', raw: true });
  check('admin login redirects', adminLogin.status === 302 || adminLogin.status === 200, adminLogin.status);
  const page = await admin.call('/admin');
  check('admin page lists the centre', page.status === 200 && page.data.includes(code), page.status);

  // find the centre id from the reset form
  const m = String(page.data).match(/name="center_id" value="([^"]+)"/);
  check('reset form present', !!m, String(page.data).slice(0, 200));
  const centerId = m[1];
  const reset = await admin.call('/admin/reset-owner', { method: 'POST', body: `center_id=${encodeURIComponent(centerId)}`, raw: true });
  check('reset returns 200', reset.status === 200, reset.status);
  const pwMatch = String(reset.data).match(/<div class="pw">([^<]+)<\/div>/);
  check('reset shows a new password once', !!pwMatch && pwMatch[1].length >= 12, pwMatch ? 'len ' + pwMatch[1].length : 'none');
  const freshPw = pwMatch[1];

  const afterReset = client();
  const loginNew = await afterReset.call('/api/auth/login', { method: 'POST', body: { username: 'owner1', password: freshPw, center_code: code } });
  check('new password logs in', loginNew.status === 200, loginNew);
  const oldOwner = await owner.call('/api/auth/me');
  check('reset killed the previous session', oldOwner.status === 401, oldOwner);

  /* ---------- 3. throttling ---------- */
  const attacker = client();
  let last = null;
  for (let i = 0; i < 8; i++) {
    last = await attacker.call('/api/auth/login', { method: 'POST', body: { username: 'owner1', password: 'wrong-pass-' + i } });
  }
  check('8 wrong attempts give 400 with a hint', last.status === 400, last);
  const locked = await attacker.call('/api/auth/login', { method: 'POST', body: { username: 'owner1', password: 'NewOwnerPass456!' } });
  check('correct password is refused while locked (429)', locked.status === 429, locked);
  check('lock message mentions minutes', /دقيقة/.test(JSON.stringify(locked.data)), locked.data);

  /* ---------- 4. rotating X-Forwarded-For must not buy extra attempts ----------
     The chain below is the shape the live service actually produces: whatever the
     client types comes first, then the caller the platform saw, then its CDN edge
     and its internal proxy. Only the typed part changes here. */
  const rotator = client();
  const chain = (i) => `10.0.0.${i}, 198.51.100.${i}, 203.0.113.7, 172.71.1.1, 10.196.170.92`;
  let rotLast = 0;
  for (let i = 1; i <= 15; i++) {
    const r = await rotator.call('/api/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': chain(i) },
      body: { username: 'rotator', password: 'wrong-' + i },
    });
    rotLast = r.status;
  }
  check('rotating the header cannot rotate the address (same caller locks)', rotLast === 429, rotLast);

  const neighbour = client();
  const neighbourLogin = await neighbour.call('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Forwarded-For': chain(99) },
    body: { username: 'owner1', password: freshPw },
  });
  check('a different user on the same caller is not locked out', neighbourLogin.status === 200, neighbourLogin);

  /* ---------- 5. the Basic-auth shortcut is counted with the form ---------- */
  const basic = (user, pass, i) => fetch(BASE + '/admin/login', {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Authorization: 'Basic ' + Buffer.from(user + ':' + pass).toString('base64'),
      'X-Forwarded-For': chain(i || 1),
    },
  });
  let basicLast = 0;
  for (let i = 1; i <= 10; i++) basicLast = (await basic('root', 'wrong-' + i, i)).status;
  check('wrong Basic passwords end in 429', basicLast === 429, basicLast);
  const basicRight = await basic('root', 'RootPass123!', 11);
  check('Basic auth is refused while the panel is locked', basicRight.status === 429, basicRight.status);
  const formWhileLocked = await client().call('/admin/login', {
    method: 'POST', raw: true, headers: { 'X-Forwarded-For': chain(12) }, body: 'username=root&password=RootPass123!',
  });
  check('the form is locked by the same counter', formWhileLocked.status === 429, formWhileLocked.status);

  console.log(JSON.stringify({ ok: true, checks: results.length, results }, null, 1));
} catch (err) {
  console.error('TEST ERROR:', err.message);
  console.error('--- server log ---\n' + log.slice(-3000));
  console.log(JSON.stringify({ ok: false, results }, null, 1));
  process.exitCode = 1;
} finally {
  child.kill('SIGKILL');
}
