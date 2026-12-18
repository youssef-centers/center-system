import io

p = '/downloads/center-system/server.mjs'
s = io.open(p, encoding='utf-8').read()
n = 0


def rep(old, new, label):
    global s, n
    assert s.count(old) == 1, (label, s.count(old))
    s = s.replace(old, new)
    n += 1
    print('ok:', label)


rep("""const loginAttempts = new Map();""",
    """const loginAttempts = new Map();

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
}""",
    'takeToken')

rep("""      const next = Object.assign({}, doc.settings || {}, patch);""",
    """      const next = Object.assign({}, doc.settings || {}, patch);
      // a logo travels inside the settings document, so it must stay small
      const logo = String(next.logo || '');
      if (logo) {
        const cut = logo.indexOf(',');
        const bytes = cut < 0 ? logo.length : Math.floor((logo.length - cut - 1) * 3 / 4);
        if (bytes > 200 * 1024) return sendJson(res, 413, { error: 'اللوجو كبير — لازم يكون أقل من ٢٠٠ كيلوبايت.' });
      }""",
    'logo size cap')

io.open(p, 'w', encoding='utf-8').write(s)
print('replacements:', n)
