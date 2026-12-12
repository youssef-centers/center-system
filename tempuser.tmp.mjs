import fs from 'node:fs';
import crypto from 'node:crypto';
import { openStore } from '/downloads/center-system/core/store.mjs';
import { hashPassword, newId } from '/downloads/center-system/core/auth.mjs';
const store = await openStore({});
const c = await store.getCenterByCode('CODE-REDACTED');
const d = c.data;
d.users = (d.users || []).filter((u) => u.username !== 'tv_check');
const pw = crypto.randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
fs.writeFileSync('/tmp/tv_check_pw.txt', pw + '\n', { mode: 0o600 });
d.users.push({ id: newId('usr'), name: 'مراجعة الشاشة', role: 'owner', phone: '', active: 1, subject: '',
  username: 'tv_check', created_at: new Date().toISOString(), password_hash: hashPassword(pw) });
await store.saveCenter(c.id, d);
await store.replaceLogins(c.id, d.users);
console.log('temp owner tv_check created; users now', d.users.length, '| login:', !!(await store.getLogin('tv_check')));
