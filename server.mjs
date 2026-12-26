// Started by app.js, the file pm2 runs (see ecosystem.config.js). It gets the
// app ready by itself, so a deploy is only "put the new code here and restart":
//
//   1. the packages are installed when package-lock.json changed,
//   2. the app is built when its source changed,
//   3. then it serves the app on PORT.
//
// While 1 and 2 run, visitors get a short "back in a minute" page (HTTP 503,
// so Stripe and Firsty send their notices again later). /healthz says where
// it is: {"state":"preparing"|"ready"|"failed","step":…}.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3002;
const host = process.env.HOST || '127.0.0.1';
const stampDir = path.join(root, '.prepare');
const BUILD_DIR = '.next-build'; // a new build lands here and replaces .next only when it succeeded

const status = { state: 'preparing', step: 'checking', since: new Date().toISOString() };
let handle = null;

const say = (...a) => console.log(new Date().toISOString(), '[esim]', ...a);

/** A fingerprint of files: paths and contents. */
function fingerprint(entries) {
  const h = createHash('sha256');
  const walk = (rel) => {
    const abs = path.join(root, rel);
    let st;
    try { st = fs.statSync(abs); } catch { return; }
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(abs).sort()) walk(path.join(rel, name));
    } else {
      h.update(rel).update('\0').update(fs.readFileSync(abs)).update('\0');
    }
  };
  for (const e of entries) walk(e);
  return h.digest('hex');
}

const read = (file) => { try { return fs.readFileSync(path.join(stampDir, file), 'utf8').trim(); } catch { return ''; } };
const write = (file, value) => { fs.mkdirSync(stampDir, { recursive: true }); fs.writeFileSync(path.join(stampDir, file), value + '\n'); };
const exists = (rel) => fs.existsSync(path.join(root, rel));

function run(step, command, args, env) {
  status.step = step;
  say(step, '…');
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${step} ended with code ${code}`))));
  });
}

async function prepare() {
  // npm and the build must not see NODE_ENV=production (pm2 sets it): the
  // build decides its own mode.
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1' };
  delete env.NODE_ENV;

  const deps = fingerprint(['package-lock.json']);
  if (read('deps') !== deps || !exists('node_modules/next/package.json')) {
    await run('installing packages', 'npm', ['ci', '--include=dev', '--no-audit', '--no-fund'], env);
    write('deps', deps);
  }

  const source = fingerprint(['package-lock.json', 'next.config.mjs', 'postcss.config.mjs', 'tsconfig.json', 'src', 'public', 'i18n']);
  if (read('build') !== source || !exists('.next/BUILD_ID')) {
    fs.rmSync(path.join(root, BUILD_DIR), { recursive: true, force: true });
    await run('building', process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'build'], { ...env, ESIM_BUILD_DIR: BUILD_DIR });
    status.step = 'switching to the new build';
    fs.rmSync(path.join(root, '.next-old'), { recursive: true, force: true });
    if (exists('.next')) fs.renameSync(path.join(root, '.next'), path.join(root, '.next-old'));
    fs.renameSync(path.join(root, BUILD_DIR), path.join(root, '.next'));
    fs.rmSync(path.join(root, '.next-old'), { recursive: true, force: true });
    write('build', source);
  }
}

async function serve() {
  status.step = 'starting';
  process.env.NODE_ENV = 'production';
  const { default: next } = await import('next');
  const app = next({ dev: false, dir: root, hostname: host, port });
  await app.prepare();
  handle = app.getRequestHandler();
  status.state = 'ready';
  status.step = '';
  status.since = new Date().toISOString();
  say('ready on', `${host}:${port}`);
}

const WAIT_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="20"><title>Back in a minute</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070A19;color:#E8ECF4;font:16px/1.6 system-ui,sans-serif}main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:0;color:#AAB4C8}</style></head>
<body><main><h1>Back in a minute</h1><p>This page is being updated. It reloads by itself.</p></main></body></html>`;

http
  .createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(status.state === 'failed' ? 500 : 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(status));
      return;
    }
    if (handle) {
      handle(req, res).catch((e) => {
        console.error('[esim] request failed:', e instanceof Error ? e.message : e);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return;
    }
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '60', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.end(WAIT_PAGE);
  })
  .listen(port, host, () => say('listening on', `${host}:${port}`));

try {
  await prepare();
  await serve();
} catch (e) {
  const step = status.step;
  console.error('[esim]', step, 'failed:', e instanceof Error ? e.message : e);
  // A build that failed leaves the build before it in place: keep serving that one.
  if (step === 'building' && exists('.next/BUILD_ID')) {
    try {
      await serve();
      status.update = 'The new version could not be built; the one before it is running.';
    } catch (e2) {
      console.error('[esim] the build before it could not start either:', e2 instanceof Error ? e2.message : e2);
      status.state = 'failed';
      status.step = step;
    }
  } else {
    status.state = 'failed';
    status.step = step;
  }
}
