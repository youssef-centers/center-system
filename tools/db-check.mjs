// Validate the Neon connection with the app's own store layer.
import { openStore } from '../core/store.mjs';

const s = await openStore({ databaseUrl: process.env.DATABASE_URL });
const centers = await s.listCenters();
console.log('connected to', (process.env.DATABASE_URL || '').split('@')[1]?.split('/')[0]);
console.log('centers:', centers.length);
const created = await s.createCenter({
  code: 'PING01',
  name: 'ping',
  data: { me: { user: { id: 'u1', name: 'x' }, center: { name: 'ping', center_code: 'PING01' } }, users: [], settings: {} },
});
const back = await s.getCenterByCode('PING01');
console.log('roundtrip ok:', !!back && back.data.me.center.center_code === 'PING01');
await s.saveCenter(created.id, { ...back.data, marker: 1 });
const again = await s.getCenterById(created.id);
console.log('jsonb roundtrip:', again.data.marker === 1);
const tok = await s.createSession(created.id, 'u1');
const sess = await s.getSession(tok);
console.log('session ok:', !!sess && sess.center_id === created.id);
await s.close();
console.log('DB OK');
