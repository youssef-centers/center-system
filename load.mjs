// Ten concurrent users doing real work for a stretch of seconds. Each phase
// appends one line to /tmp/load-results.jsonl so the whole run can be assembled.
import pg from 'pg';
import { appendFileSync } from 'node:fs';

const B = 'https://center-system-r1ck.onrender.com';
const CODE = process.argv[4] || 'LOAD500';
const PHASE_SECONDS = Number(process.argv[2] || 95);
const WORKERS = Number(process.argv[3] || 10);

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, ssl: { rejectUnauthorized: false } });
const centre = (await db.query(`SELECT id FROM centers WHERE code = $1`, [CODE])).rows[0];
if (!centre) { console.log('no test centre'); process.exit(1); }
const login = (await db.query(`SELECT username FROM logins WHERE center_id = $1 AND username LIKE 'load%' LIMIT 1`, [centre.id])).rows[0];
await db.end();

async function session() {
  const r = await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: CODE, username: login.username, password: 'loadtest12345' }) });
  const body = await r.json();
  const cookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')])
    .filter(Boolean).map((c) => String(c).split(';')[0]).join('; ');
  return { cookie, csrf: body.csrf_token, user: body.user };
}

let s0 = await session();
for (let i = 0; i < 6 && !s0.cookie; i++) { await new Promise((r) => setTimeout(r, 3000)); s0 = await session(); }
if (!s0.cookie) { console.log('login failed'); process.exit(1); }
const H = (s) => ({ 'Content-Type': 'application/json', Cookie: s.cookie, 'x-csrf-token': s.csrf });
async function listOf(path) {
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(B + path, { headers: { Cookie: s0.cookie } });
      const j = await r.json();
      const arr = Array.isArray(j) ? j : (j.groups || j.students || []);
      if (arr.length) return arr;
      console.log('empty list from ' + path + ' (status ' + r.status + '), retry ' + i);
    } catch (e) { console.log('list ' + path + ' failed: ' + e.message); }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return [];
}
const glist = await listOf('/api/groups');
const slist = await listOf('/api/students');
if (!glist.length || !slist.length) { console.log('cannot start: empty groups/students'); process.exit(1); }
const invoices = await (await fetch(B + '/api/finance/invoices', { headers: { Cookie: s0.cookie } })).json();
const openInv = (Array.isArray(invoices) ? invoices : invoices.invoices || [])
  .filter((i) => Number(i.balance || 0) > 0).map((i) => ({ id: i.id, balance: Number(i.balance) }));

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const days = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 11, 19) - i * 86400000).toISOString().slice(0, 10));

const stats = { requests: 0, errors: 0, max: 0, sum: 0, byKind: {}, errorSamples: [] };
const deadline = Date.now() + PHASE_SECONDS * 1000;

async function timed(kind, fn) {
  const t0 = Date.now();
  let ok = true;
  try { await fn(); } catch (e) { ok = false; stats.errors += 1; if (stats.errorSamples.length < 5) stats.errorSamples.push(kind + ': ' + (e && e.message || e)); }
  const ms = Date.now() - t0;
  stats.requests += 1;
  stats.sum += ms;
  if (ms > stats.max) stats.max = ms;
  const k = stats.byKind[kind] || (stats.byKind[kind] = { n: 0, sum: 0, max: 0, err: 0 });
  k.n += 1; k.sum += ms; if (ms > k.max) k.max = ms; if (!ok) k.err += 1;
}

async function worker() {
  const s = await session();
  while (Date.now() < deadline) {
    const roll = Math.random();
    try {
      if (roll < 0.34) {
        const g = pick(glist);
        const date = pick(days);
        const members = slist.filter((x) => x.group_id === g.id || true).slice(0, 3).map((x) => ({
          student_id: x.id, status: pick(['present', 'present', 'present', 'absent', 'late']), note: '' }));
        await timed('attendance', async () => {
          const r = await fetch(B + '/api/attendance/' + g.id, { method: 'POST', headers: H(s),
            body: JSON.stringify({ session_date: date, records: members }) });
          if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 80));
        });
      } else if (roll < 0.62) {
        const g = pick(glist);
        const st = pick(slist);
        await timed('student-file', async () => {
          const r = await fetch(B + '/api/group-student/' + g.id + '/' + st.id, { headers: { Cookie: s.cookie } });
          if (!r.ok) throw new Error('HTTP ' + r.status);
        });
      } else if (roll < 0.78) {
        const st = pick(slist);
        await timed('payment', async () => {
          const cr = await fetch(B + '/api/finance/invoices', { method: 'POST', headers: H(s),
            body: JSON.stringify({ student_id: st.id, items: [{ label: 'بند اختبار حمل', amount: 60, kind: 'other' }] }) });
          if (!cr.ok) throw new Error('create HTTP ' + cr.status + ' ' + (await cr.text()).slice(0, 80));
          const made = await cr.json();
          const id = made.id || (made.invoice && made.invoice.id);
          const r = await fetch(B + '/api/finance/payments', { method: 'POST', headers: H(s),
            body: JSON.stringify({ invoice_id: id, amount: 30, method: 'cash' }) });
          if (!r.ok) throw new Error('pay HTTP ' + r.status + ' ' + (await r.text()).slice(0, 80));
        });
      } else if (roll < 0.9) {
        await timed('reports', async () => {
          const r = await fetch(B + '/api/reports/monthly', { headers: { Cookie: s.cookie } });
          if (!r.ok) throw new Error('HTTP ' + r.status);
        });
      } else {
        await timed('today-board', async () => {
          const r = await fetch(B + '/api/today-board', { headers: { Cookie: s.cookie } });
          if (!r.ok) throw new Error('HTTP ' + r.status);
        });
      }
    } catch (e) { stats.errors += 1; }
  }
}

let reported = false;
function report(note) {
  if (reported) return;
  reported = true;
  const byKind = {};
  for (const [k, v] of Object.entries(stats.byKind)) byKind[k] = { n: v.n, mean: Math.round(v.sum / v.n), max: v.max, err: v.err };
  const line = { at: new Date().toISOString(), phase_seconds: PHASE_SECONDS, workers: WORKERS, code: CODE,
    note: note || '', requests: stats.requests, errors: stats.errors,
    mean_ms: Math.round(stats.sum / Math.max(1, stats.requests)), max_ms: stats.max, byKind,
    errorSamples: stats.errorSamples };
  appendFileSync('/tmp/load-results.jsonl', JSON.stringify(line) + '\n');
  console.log(JSON.stringify(line));
}
// a stalled queue must still produce numbers: print what we have and stop
setTimeout(() => { report('watchdog: workers still in flight at deadline'); process.exit(0); }, (PHASE_SECONDS + 25) * 1000);
await Promise.all(Array.from({ length: WORKERS }, () => worker()));
report('');
