import io

# ---------- store: a real admin session table ----------
p = '/downloads/center-system/core/store.mjs'
s = io.open(p, encoding='utf-8').read()
old = "CREATE TABLE IF NOT EXISTS wa_queue ("
new = """CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash text PRIMARY KEY,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS wa_queue ("""
assert s.count(old) == 1
s = s.replace(old, new)

old = "    async close() { await close(); },"
new = """    async adminSessionCreate(tokenHash, fingerprint, expiresAt) {
      await q(`INSERT INTO admin_sessions (token_hash, fingerprint, expires_at) VALUES ($1, $2, $3)`,
        [tokenHash, fingerprint, expiresAt]);
      await q(`DELETE FROM admin_sessions WHERE expires_at <= now()`);
    },
    async adminSessionAlive(tokenHash, fingerprint) {
      const r = await q(`SELECT 1 FROM admin_sessions WHERE token_hash = $1 AND fingerprint = $2
        AND expires_at > now() LIMIT 1`, [tokenHash, fingerprint]);
      return r.rows.length > 0;
    },
    async adminSessionDrop(tokenHash) {
      await q(`DELETE FROM admin_sessions WHERE token_hash = $1`, [tokenHash]);
    },
    async adminSessionsClear() {
      await q(`DELETE FROM admin_sessions`);
    },
    async close() { await close(); },"""
assert s.count(old) == 1
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8').write(s)
print('store: admin_sessions added')

# ---------- server ----------
p = '/downloads/center-system/server.mjs'
s = io.open(p, encoding='utf-8').read()
n = 0


def rep(old, new, label):
    global s, n
    assert s.count(old) == 1, (label, s.count(old))
    s = s.replace(old, new)
    n += 1
    print('ok:', label)


# 1) a cookie or a path segment that is not valid UTF-8 must not throw
rep("""function sendJson(res, code, obj, extraHeaders = {}) {""",
    """// A hand-written or damaged cookie ("%zz") throws inside decodeURIComponent.
// It is untrusted input, so it must not be able to take the request down.
const dec = (v) => { try { return decodeURIComponent(v); } catch (e) { return String(v); } };

function sendJson(res, code, obj, extraHeaders = {}) {""",
    'dec helper')

rep("""    const k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\\+/g, ' '));
    const v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\\+/g, ' '));""",
    """    const k = dec((i < 0 ? pair : pair.slice(0, i)).replace(/\\+/g, ' '));
    const v = i < 0 ? '' : dec(pair.slice(i + 1).replace(/\\+/g, ' '));""",
    'readForm decode')

rep("""    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());""",
    """    out[part.slice(0, i).trim()] = dec(part.slice(i + 1).trim());""",
    'parseCookies decode')

for old, new, label in [
    ("""    const gid = decodeURIComponent(p.slice('/api/group-overview/'.length));""",
     """    const gid = dec(p.slice('/api/group-overview/'.length));""", 'group-overview decode'),
    ("""      const gid = decodeURIComponent(rest[0] || '');
      const sid = decodeURIComponent(rest[1] || '');""",
     """      const gid = dec(rest[0] || '');
      const sid = dec(rest[1] || '');""", 'group-student decode'),
    ("""    const gid = decodeURIComponent(rest[0] || '');
    const sid = decodeURIComponent(rest[1] || '');""",
     """    const gid = dec(rest[0] || '');
    const sid = dec(rest[1] || '');""", 'followups decode'),
]:
    if s.count(old) == 1:
        rep(old, new, label)

# 2) admin sessions on the server, hours not days
rep("""const adminCookieValue = () => {
  const wantUser = process.env.PLATFORM_ADMIN_USER || '';
  const wantPass = process.env.PLATFORM_ADMIN_PASSWORD || '';
  return createHmac('sha256', `${wantUser}:${wantPass}`).update('center-admin').digest('hex');
};""",
    """// An admin session is a random token kept on the server, not a value derived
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
].concat(isHttps(req) ? ['Secure'] : []).join('; ');""",
    'admin session helpers')

rep("""function adminAuth(req) {
  const wantUser = process.env.PLATFORM_ADMIN_USER || '';
  const wantPass = process.env.PLATFORM_ADMIN_PASSWORD || '';
  if (!wantUser || !wantPass) return 'disabled';
  if (parseCookies(req).sc_admin === adminCookieValue()) return 'ok';""",
    """async function adminAuth(req) {
  const wantUser = process.env.PLATFORM_ADMIN_USER || '';
  const wantPass = process.env.PLATFORM_ADMIN_PASSWORD || '';
  if (!wantUser || !wantPass) return 'disabled';
  const cookie = parseCookies(req).sc_admin;
  if (cookie && store && await store.adminSessionAlive(adminTokenHash(cookie), adminFingerprint())) return 'ok';""",
    'adminAuth async session')

rep("""  const state = adminAuth(req);""",
    """  const state = await adminAuth(req);""",
    'adminAuth awaited')

rep("""      clearFailures(adminKey);
      softUser.delete('admin');
      res.writeHead(302, { 'Set-Cookie': `sc_admin=${adminCookieValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`, Location: '/admin' });
      return res.end();""",
    """      clearFailures(adminKey);
      softUser.delete('admin');
      const token = newSessionToken() + newSessionToken();
      await store.adminSessionCreate(adminTokenHash(token), adminFingerprint(),
        new Date(Date.now() + ADMIN_SESSION_HOURS * 3600 * 1000));
      res.writeHead(302, {
        'Set-Cookie': adminCookieHeader(req, token, ADMIN_SESSION_HOURS * 3600),
        Location: '/admin',
      });
      return res.end();""",
    'admin login mints session')

rep("""  if (state === 'deny') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });""",
    """  if (state === 'deny') {
    // not signed in is a 401, not a 200 that happens to contain a form
    res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });""",
    'admin deny 401')

rep("""  if (url.pathname === '/admin/login' && req.method === 'POST') {""",
    """  if (url.pathname === '/admin/logout' && (req.method === 'POST' || req.method === 'GET')) {
    const cookie = parseCookies(req).sc_admin;
    if (cookie) await store.adminSessionDrop(adminTokenHash(cookie));
    res.writeHead(302, { 'Set-Cookie': adminCookieHeader(req, '', 0), Location: '/admin' });
    return res.end();
  }

  if (url.pathname === '/admin/login' && req.method === 'POST') {""",
    'admin logout')

# 3) a body over the limit is a 413, not a 500
rep("""  } catch (err) {
    console.error('request failed', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'حصل خطأ في السيرفر.' });
    else res.end();
  }""",
    """  } catch (err) {
    const status = err && err.status ? Number(err.status) : 500;
    if (status === 413) {
      if (!res.headersSent) sendJson(res, 413, { error: 'الملف كبير عن الحد المسموح.' });
      else res.end();
      return;
    }
    console.error('request failed', err);
    if (!res.headersSent) sendJson(res, status >= 400 && status < 600 ? status : 500, { error: 'حصل خطأ في السيرفر.' });
    else res.end();
  }""",
    'honour err.status')

# 4) a small brake on the two heavy upload paths, per centre
rep("""  if (p === '/api/preview-table' && method === 'POST') {""",
    """  if ((p === '/api/preview-table' || p === '/api/import/students') && method === 'POST'
    && !takeToken('heavy|' + center.id, 5, 60 * 1000)) {
    return sendJson(res, 429, { error: 'طلبات كتير على الرفع. استنى دقيقة وجرب تاني.' });
  }

  if (p === '/api/preview-table' && method === 'POST') {""",
    'upload rate limit')

io.open(p, 'w', encoding='utf-8').write(s)
print('replacements:', n)
