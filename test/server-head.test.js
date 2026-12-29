/**
 * Uptime monitors ask with HEAD, not GET. The login used to answer HEAD /login with a redirect
 * to /login, forever, so a working site was reported down (2026-12-29). This runs the real
 * server.js, with the login on, its data and ratings in a scratch folder.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from '../auth.js';

const dir = mkdtempSync(join(tmpdir(), 'server-head-'));
let server;
let base;

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], {
    // Only these settings: nothing from .env or the shell reaches the test server.
    env: {
      PORT: String(port), DATA_DIR: dir, SELECTIONS_FILE: join(dir, 'selections.db'),
      JWT_SECRET: 'x'.repeat(32), LOGIN_PASSWORD_HASH: hashPassword('a test password'),
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    if (server.exitCode !== null) throw new Error(`server.js exited with ${server.exitCode}`);
    try { await fetch(`${base}/healthz`); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('server.js did not start within 10 s');
});

after(async () => {
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, 'exit');
  }
  rmSync(dir, { recursive: true, force: true });
});

const head = (path) => fetch(base + path, { method: 'HEAD', redirect: 'manual' });

test('HEAD / goes to the login page, and the login page answers 200', async () => {
  const first = await head('/');
  assert.equal(first.status, 302);
  assert.equal(first.headers.get('location'), '/login');
  assert.equal((await head('/login')).status, 200);
});

test('HEAD /healthz answers 200', async () => {
  assert.equal((await head('/healthz')).status, 200);
});

test('HEAD gets no further than GET without a login', async () => {
  const mine = await head('/mine');
  assert.equal(mine.status, 302);
  assert.equal(mine.headers.get('location'), '/login');
  assert.equal((await head('/api/dataset')).status, 401);
});
