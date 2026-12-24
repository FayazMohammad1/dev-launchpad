import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProjectRuntime } from '../frontend/src/lib/runtime.ts';
import { publish } from '../frontend/src/lib/github.ts';
import { parseBoltArtifact } from '../frontend/src/lib/boltParser.ts';

test('artifact parsing preserves raw source and rejects unsafe or incomplete files', () => {
  const action = path => `<boltAction filePath="${path}" type="file">a &amp; b</boltAction>`;
  assert.deepEqual(parseBoltArtifact(action('src/App.tsx')), { 'src/App.tsx': 'a &amp; b' });
  assert.throws(() => parseBoltArtifact(action('../escape')));
  assert.throws(() => parseBoltArtifact('<boltArtifact>' + action('file')));
});

test('publish creates a private repo and commits only eligible files without forcing the branch', async t => {
  const responses = [
    { full_name: 'developer/demo', default_branch: 'trunk', html_url: 'https://github.com/developer/demo' },
    { sha: 'parent', commit: { tree: { sha: 'base' } } },
    { sha: 'tree' }, { sha: 'commit' }, {},
  ];
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer test');
    assert.ok(url.startsWith('https://api.github.com/'));
    calls.push([url, init.method, init.body && JSON.parse(init.body)]);
    return Response.json(responses.shift());
  });
  const files = { '.env': 'secret', 'dir/.env.local': 'secret', '.data/store.json': 'secret',
    '.github/workflows/job.yml': 'secret', 'src/App.tsx': 'app' };
  const url = await publish('test', 'demo', true, files, () => {});
  assert.equal(url, 'https://github.com/developer/demo');
  assert.equal(calls[0][2].private, true);
  assert.equal(JSON.stringify(calls).includes('secret'), false);
  assert.equal(calls[2][2].tree[0].content, 'app');
  assert.deepEqual(calls[4], ['https://api.github.com/repos/developer/demo/git/refs/heads/trunk', 'PATCH', { sha: 'commit', force: false }]);
});

test('mount precedes install, server readiness is captured, and edits restart only when necessary', async () => {
  const events = [];
  let ready;
  const container = {
    async mount(tree) {
      assert.equal(tree.server.directory['index.js'].file.contents, 'server');
      events.push('mounted');
    },
    fs: {
      async writeFile(path) { events.push(path); },
      async mkdir() {},
      async readFile(path) { assert.equal(path, 'package-lock.json'); return 'lock'; },
    },
    on(name, callback) {
      assert.equal(name, 'server-ready');
      ready = callback;
      return () => { ready = null; };
    },
    async spawn(command, args) {
      events.push(command + ' ' + args[0]);
      const output = new ReadableStream({ start(controller) { controller.close(); } });
      if (args[0] === 'install') return { output, exit: Promise.resolve(0) };
      ready(3000, 'https://preview');
      const { promise, resolve } = Promise.withResolvers();
      return { output, exit: promise, kill() { events.push('stop'); resolve(0); } };
    },
  };
  const runtime = new ProjectRuntime(container, state => events.push(state.url || state.phase), () => {}, lock => events.push(lock));
  const files = { 'package.json': '{"scripts":{"dev":"node server/index.js"}}', 'server/index.js': 'server' };
  await Promise.all([runtime.sync(files, false), runtime.sync(files, true)]);
  assert.deepEqual(events, ['Mounting project…', 'mounted', 'Ready', 'Installing dependencies…', 'npm install', 'lock', 'Starting server…', 'npm run', 'https://preview']);
  files['src/App.tsx'] = 'client';
  await runtime.sync(files, true);
  assert.equal(events.at(-1), 'src/App.tsx');
  files['server/index.js'] = 'changed';
  await runtime.sync(files, true);
  assert.equal(events.filter(x => x === 'stop').length, 1);
  assert.equal(events.filter(x => x === 'npm install').length, 1);
  files['package.json'] += ' ';
  await runtime.sync(files, true);
  assert.equal(events.filter(x => x === 'npm install').length, 2);
});
