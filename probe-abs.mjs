import pg from 'pg';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createEngine } = require('./core/engine.cjs');

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: { rejectUnauthorized: false } });
const { rows } = await pool.query(`SELECT data FROM centers WHERE code='DNJETF'`);
const doc = rows[0].data;
const owner = doc.users.find(u => u.role === 'owner');
const engine = createEngine(doc, owner.id, {
  checkPassword: () => true, setPassword: () => {},
  studentCode: (n) => 'S' + String(n).padStart(5, '0'),
  invoiceNumber: (n) => 'INV-' + String(n).padStart(4, '0'),
});
const gid = 'grp-ff2f0b00-015e-4413-a387-2ab5880697aa';
const rowsOut = await engine.api('/api/attendance/' + gid + '?session_date=2026-12-18');
console.log('rows', rowsOut.length);
rowsOut.forEach(r => console.log(' ', r.name, '|', r.status, '| abs:', JSON.stringify(r.abs)));
// a group with more history
const g2 = (doc.groups || []).find(g => g.name && g.name.indexOf('أولى اعدادي') >= 0) || (doc.groups || [])[1];
const r2 = await engine.api('/api/attendance/' + g2.id + '?session_date=2026-12-18');
console.log('\ngroup', g2.name, 'rows', r2.length);
r2.slice(0, 8).forEach(r => console.log(' ', r.name, '|', r.status, '| abs:', JSON.stringify(r.abs)));
await pool.end();
