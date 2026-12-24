import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { parseBoltArtifact } from '../frontend/src/lib/boltParser.ts';

async function serve(cwd, args, check) {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  socket.close();
  await once(socket, 'close');
  const child = spawn(process.execPath, args.map(arg => arg === 'PORT' ? String(port) : arg), {
    cwd, env: { PATH: process.env.PATH, GEMINI_API_KEY: 'fixture', PORT: String(port) }, stdio: 'inherit',
  });
  const exit = once(child, 'exit');
  try {
    const get = (path, options) => fetch('http://127.0.0.1:' + port + path, options);
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
      if (await get('/').catch(() => false)) return await check(get);
      await new Promise(done => setTimeout(done, 100));
    }
    assert.fail('Starter did not boot');
  } finally {
    child.kill();
    await exit;
  }
}

for (const type of ['react', 'node', 'fullstack']) {
  test(type + ' starter', async t => {
    const { basePrompt } = await import('../backend/dist/defaults/' + type + '.js');
    const files = parseBoltArtifact(basePrompt);
    const manifest = JSON.parse(files['package.json']);
    const cwd = await mkdtemp(join(tmpdir(), 'launchpad-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(cwd, path)), { recursive: true });
      await writeFile(join(cwd, path), text);
    }
    // Exercise the templates offline using the two apps' installed packages.
    for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) {
      const target = join(cwd, 'node_modules', name);
      await mkdir(dirname(target), { recursive: true });
      await symlink(resolve(['express', 'dotenv'].includes(name) ? 'backend' : 'frontend', 'node_modules', name), target);
    }
    const vite = resolve('frontend/node_modules/vite/bin/vite.js');
    const dev = type === 'react' ? [vite, '--host', '127.0.0.1', '--port', 'PORT'] : ['server/index.js'];
    assert.equal(manifest.scripts.dev, type === 'react' ? 'vite' : 'node server/index.js');
    await serve(cwd, dev, async get => {
      if (type !== 'node') {
        assert.match(await (await get('/')).text(), /src\/main.tsx/);
        assert.equal((await get('/src/App.tsx')).status, 200);
      }
      if (type === 'react') return;
      assert.deepEqual(await (await get('/api/health')).json(), { ok: true });
      assert.equal((await get('/api/missing')).status, 404);
      const post = name => get('/api/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      assert.equal((await post(' ')).status, 400);
      assert.equal((await post('demo')).status, 201);
      assert.equal((await (await get('/api/items')).json())[0].name, 'demo');
    });
    if (type !== 'node') execFileSync(process.execPath, [vite, 'build'], { cwd });
    if (type === 'fullstack') await serve(cwd, ['server/index.js', '--production'], async get => {
      assert.match(await (await get('/')).text(), /assets\//);
      assert.equal((await (await get('/api/items')).json())[0].name, 'demo');
    });
  });
}

test('template endpoint returns the selected starter without a model call', async () => {
  await serve(resolve('backend'), ['dist/index.js'], async get => {
    for (const projectType of ['react', 'node', 'fullstack']) {
      const response = await get('/template', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectType, prompt: 'test' }),
      });
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.projectType, projectType);
      const files = parseBoltArtifact(data.uiPrompts[0]);
      assert.equal('server/api.js' in files, projectType !== 'react');
      assert.equal('src/App.tsx' in files, projectType !== 'node');
      assert.ok(data.prompts.some(prompt => prompt.includes(data.uiPrompts[0])));
    }
    const bad = await get('/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(bad.status, 400);
  });
});
