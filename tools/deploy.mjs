// One-shot deploy: GitHub repo -> Render free web service -> Neon Postgres.
// Needs env: GITHUB_TOKEN, RENDER_API_KEY, DATABASE_URL,
//            PLATFORM_ADMIN_USER, PLATFORM_ADMIN_PASSWORD
// Optional: REPO_NAME (default center-system), RENDER_REGION (default frankfurt)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const GH = process.env.GITHUB_TOKEN;
const RK = process.env.RENDER_API_KEY;
const DB = process.env.DATABASE_URL;
const ADMIN_USER = process.env.PLATFORM_ADMIN_USER;
const ADMIN_PASS = process.env.PLATFORM_ADMIN_PASSWORD;
const REPO = process.env.REPO_NAME || 'center-system';
const REGION = process.env.RENDER_REGION || 'frankfurt';
const ROOT = '/downloads/center-system';

for (const [k, v] of Object.entries({ GITHUB_TOKEN: GH, RENDER_API_KEY: RK, DATABASE_URL: DB, PLATFORM_ADMIN_USER: ADMIN_USER, PLATFORM_ADMIN_PASSWORD: ADMIN_PASS })) {
  if (!v) { console.error(`missing env ${k}`); process.exit(1); }
}

const gh = async (path, opts = {}) => {
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${GH}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'center-system-deploy',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
  if (!res.ok) throw new Error(`GitHub ${path} -> ${res.status} ${text.slice(0, 300)}`);
  return body;
};

const render = async (path, opts = {}) => {
  const res = await fetch(`https://api.render.com/v1${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${RK}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
  if (!res.ok) throw new Error(`Render ${path} -> ${res.status} ${text.slice(0, 400)}`);
  return body;
};

const run = (args, cwd = ROOT) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

/* 1. GitHub */
const me = await gh('/user');
const owner = me.login;
console.log('github user:', owner);

let repo;
try {
  repo = await gh(`/repos/${owner}/${REPO}`);
  console.log('repo exists:', repo.html_url);
} catch (e) {
  repo = await gh('/user/repos', {
    method: 'POST',
    body: JSON.stringify({ name: REPO, private: false, description: 'نظام إدارة السناتر — سيرفر وقاعدة بيانات' }),
  });
  console.log('repo created:', repo.html_url);
}

/* 2. push the code */
const remote = `https://x-access-token:${GH}@github.com/${owner}/${REPO}.git`;
try { run(['init', '-b', 'main']); } catch (e) { /* already a repo */ }
run(['add', '-A']);
try { run(['-c', 'user.name=deploy', '-c', 'user.email=deploy@example.com', 'commit', '-m', 'centre system: server + database']); }
catch (e) { console.log('nothing new to commit'); }
try { run(['remote', 'remove', 'origin']); } catch (e) { /* no remote */ }
run(['remote', 'add', 'origin', remote]);
run(['push', '-f', 'origin', 'main']);
console.log('pushed to', repo.html_url);

/* 3. Render service */
const owners = await render('/owners?limit=20');
const ownerId = (Array.isArray(owners) ? owners[0].owner?.id || owners[0].id : null);
if (!ownerId) throw new Error('no Render owner found');
console.log('render owner:', ownerId);

const existing = await render(`/services?limit=100`);
const already = (Array.isArray(existing) ? existing : []).map((x) => x.service || x).find((s) => s && s.name === REPO);
let service = already;
if (already) {
  console.log('service exists:', already.id);
} else {
  service = await render('/services', {
    method: 'POST',
    body: JSON.stringify({
      type: 'web_service',
      name: REPO,
      ownerId,
      repo: `https://github.com/${owner}/${REPO}`,
      branch: 'main',
      autoDeploy: 'yes',
      serviceDetails: {
        env: 'docker',
        plan: 'free',
        region: REGION,
        healthCheckPath: '/healthz',
        envSpecificDetails: { dockerfilePath: './Dockerfile' },
        envVars: [
          { key: 'DATABASE_URL', value: DB },
          { key: 'PLATFORM_ADMIN_USER', value: ADMIN_USER },
          { key: 'PLATFORM_ADMIN_PASSWORD', value: ADMIN_PASS },
        ],
      },
    }),
  });
  console.log('service created:', service.id);
}

/* 4. wait for the URL and a live deploy */
const id = service.id || service.service?.id;
let url = '';
for (let i = 0; i < 60; i++) {
  const s = await render(`/services/${id}`);
  const svc = s.service || s;
  url = svc.serviceDetails?.url || svc.url || '';
  const status = svc.suspended === 'suspended' ? 'suspended' : 'active';
  console.log(`[${i}] url=${url || '-'} status=${status}`);
  if (url) {
    try {
      const h = await fetch(`${url}/healthz`);
      if (h.ok) { console.log('LIVE:', url, await h.text()); break; }
    } catch (e) { /* still building */ }
  }
  await new Promise((r) => setTimeout(r, 10000));
}

writeFileSync('/tmp/deploy-result.json', JSON.stringify({ owner, repo: repo.html_url, service_id: id, url }, null, 2));
console.log('done', url);
