import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

/**
 * The process a host actually runs.
 *
 * `createApiHealthCheck` was written, unit-tested and documented, and the live service went on
 * answering `{"status":"ok"}` without a commit, because `server.mjs` — the file Render starts —
 * never called it. A function being right says nothing about whether the entry point uses it, so
 * these start `server.mjs` itself and ask it over HTTP.
 *
 * It imports `./dist/…`, which a test run does not build. A resolve hook sends those imports to
 * the matching `src/…ts` instead, so what is exercised is the source as it stands — never
 * whatever build happens to be lying in `dist`, which would be this same failure over again.
 */
const serverUrl = new URL('../server.mjs', import.meta.url);
const asModule = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

/** `replacing` is the source of any exports the server is to be given in place of the real ones. */
const fromSource = (replacing: string) => {
  const source = new URL('./src/index.ts', serverUrl).href;
  const index = replacing ? asModule(`export * from ${JSON.stringify(source)};\n${replacing}`) : source;
  return `
import { registerHooks } from 'node:module';
registerHooks({
  resolve(specifier, context, next) {
    const served = context.parentURL === ${JSON.stringify(serverUrl.href)} && specifier === './dist/index.js';
    return next(served ? ${JSON.stringify(index)} : specifier, context);
  },
});`;
};

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

/**
 * Starts `server.mjs` with only the environment given, so a commit variable set where the tests
 * happen to run cannot leak in. Nothing is written to disk and nothing is fetched at startup.
 */
async function startServer(env: Record<string, string>, replacing = '') {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', asModule(fromSource(replacing)), fileURLToPath(serverUrl)], {
    env: { IBID_API_PORT: String(port), IBID_CACHE_ENTRIES: '0', IBID_COMMISSION_CASE_DATA: 'off', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
  await new Promise<void>((resolve, reject) => {
    // One that neither listens nor ends would otherwise keep the whole run waiting.
    const limit = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`server.mjs was not listening after 30 seconds:\n${output}`));
    }, 30_000);
    child.stdout.on('data', () => { if (output.includes('Ibid API listening')) { clearTimeout(limit); resolve(); } });
    child.once('exit', (code, signal) => { clearTimeout(limit); reject(new Error(`server.mjs exited (${code ?? signal}) before listening:\n${output}`)); });
  });
  return {
    port,
    get: (path: string) => fetch(`http://127.0.0.1:${port}${path}`),
    async stop() {
      // Ended by a signal, a process has no exit code, and its `exit` has already been and gone.
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill();
      await once(child, 'exit');
    },
  };
}

describe('server.mjs', () => {
  test('names the build answering /api/health, as HOSTING tells a reader to check', async () => {
    const server = await startServer({ IBID_COMMIT: 'abc1234' });
    try {
      const response = await server.get('/api/health');
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: 'ok', commit: 'abc1234' });
    } finally {
      await server.stop();
    }
  });

  test('names the commit Render sets, with nothing configured', async () => {
    // The live service has no `IBID_COMMIT`; this variable is the one it actually answers with.
    const server = await startServer({ RENDER_GIT_COMMIT: 'e672ab7' });
    try {
      assert.deepEqual(await (await server.get('/api/health')).json(), { status: 'ok', commit: 'e672ab7' });
    } finally {
      await server.stop();
    }
  });

  test('leaves the commit out where nothing says what the build is', async () => {
    const server = await startServer({});
    try {
      assert.deepEqual(await (await server.get('/api/health')).json(), { status: 'ok' });
    } finally {
      await server.stop();
    }
  });

  test('answers 500 to a request it fails on, and is still there afterwards', async () => {
    // Whatever goes wrong while answering, it is that request's failure and not the service's.
    const server = await startServer({}, "export const createApiHealthCheck = () => { throw new Error('unforeseen'); };");
    try {
      assert.equal((await server.get('/api/health')).status, 500);
      assert.equal((await server.get('/api/sources')).status, 400);
    } finally {
      await server.stop();
    }
  });

  test('answers a malformed request, and is still there afterwards', async () => {
    // Each of the first two ended the process, and with it the service for everyone.
    // Written to the socket, because `fetch` will not send them.
    const server = await startServer({});
    try {
      for (const request of [
        'GET // HTTP/1.1\r\nHost: x\r\n', 'GET / HTTP/1.1\r\nHost: a b\r\n', 'GET http://[ HTTP/1.1\r\nHost: x\r\n',
        'GET /%zz HTTP/1.1\r\nHost: x\r\n',
      ]) {
        const socket = connect(server.port, '127.0.0.1');
        socket.end(`${request}Connection: close\r\n\r\n`);
        let answer = '';
        for await (const chunk of socket.setEncoding('utf8')) answer += chunk;
        assert.match(answer, /^HTTP\/1\.1 4\d\d /, request);
        assert.equal((await server.get('/api/health')).status, 200, request);
      }
    } finally {
      await server.stop();
    }
  });
});
