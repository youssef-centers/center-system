// Create the GitHub repo (if needed) and push the app code to it.
import { execFileSync } from 'node:child_process';

const TOKEN = process.env.GITHUB_TOKEN;
const REPO = process.env.REPO_NAME || 'center-system';
const ROOT = '/downloads/center-system';
if (!TOKEN) throw new Error('missing GITHUB_TOKEN');

const gh = async (path, opts = {}) => {
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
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

const run = (args) => execFileSync('git', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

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

const remote = `https://x-access-token:${TOKEN}@github.com/${owner}/${REPO}.git`;
try { run(['init', '-b', 'main']); } catch (e) {}
run(['add', '-A']);
try {
  run(['-c', 'user.name=youssef-centers', '-c', 'user.email=zero200967+center@gmail.com', 'commit', '-m', 'report card links, excel import/export, whatsapp dry-run outbox, subscription plans']);
} catch (e) { console.log('nothing new to commit'); }
try { run(['remote', 'remove', 'origin']); } catch (e) {}
run(['remote', 'add', 'origin', remote]);
run(['push', '-f', 'origin', 'main']);
console.log('pushed:', repo.html_url);
