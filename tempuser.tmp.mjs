import fs from 'node:fs';
import crypto from 'node:crypto';
import { openStore } from '/downloads/center-system/core/store.mjs';
import { hashPassword, newId } from '/downloads/center-system/core/auth.mjs';

const store = await openStore({});
const c = await store.getCenterByCode('CODE-REDACTED');
const d = c.data;

const existing = (d.users || []).find((u) => u.username === 'demo_check');
if (existing) { console.log('already exists'); process.exit(0); }

const pw = crypto.randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
fs.writeFileSync('/tmp/demo_check_pw.txt', pw + '\n', { mode: 0o600 });

d.users.push({
  id: newId('usr'),
  name: 'مراجعة مؤقتة',
  role: 'secretary',
  phone: '',
  active: 1,
  subject: '',
  username: 'demo_check',
  created_at: new Date().toISOString(),
  password_hash: hashPassword(pw),
});
await store.saveCenter(c.id, d);
console.log('created user demo_check (secretary), password written to /tmp/demo_check_pw.txt');
