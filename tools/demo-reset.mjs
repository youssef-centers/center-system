// Puts the showcase centre back the way it was handed out.
// Removes only the records the seeder wrote (demo: true), seeds a fresh set,
// then polishes the names. Safe to run as often as a prospect wrecks the data.
//
//   SEED_CENTER_CODE=<the showcase centre's code> node tools/demo-reset.mjs
//
import { spawnSync } from 'node:child_process';

const CODE = String(process.env.SEED_CENTER_CODE || '').trim().toUpperCase();
if (!CODE) { console.error('set SEED_CENTER_CODE to the showcase centre code'); process.exit(1); }

const run = (script) => {
  const r = spawnSync(process.execPath, [new URL(script, import.meta.url).pathname], {
    env: { ...process.env, SEED_CENTER_CODE: CODE },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  if (r.status !== 0) {
    console.error(script + ' failed:\n' + (r.stdout || '').slice(-1500) + '\n' + (r.stderr || '').slice(-1500));
    process.exit(1);
  }
  return r.stdout;
};

run('./remove-demo-data.mjs');
run('./seed-demo-data.mjs');
const out = run('./demo-polish.mjs');
console.log(out.trim().split('\n').slice(-4).join('\n'));
console.log('demo centre ' + CODE + ' reseeded');
