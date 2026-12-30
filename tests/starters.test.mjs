import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { parseBoltArtifact } from '../frontend/src/lib/boltParser.ts';

async function serve(cwd, args, check, database = ':memory:', env = {}) {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  socket.close();
  await once(socket, 'close');
  const child = spawn(
    process.execPath,
    args.map((arg) => (arg === 'PORT' ? String(port) : arg)),
    {
      cwd,
      env: {
        PATH: process.env.PATH,
        GEMINI_API_KEY: 'fixture',
        LIFTOFF_DB: database,
        PORT: String(port),
        ...env,
      },
      stdio: 'inherit',
    },
  );
  const exit = once(child, 'exit');
  try {
    const get = (path, options) => fetch('http://127.0.0.1:' + port + path, options);
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
      if (await get('/').catch(() => false)) return await check(get);
      await new Promise((done) => setTimeout(done, 100));
    }
    assert.fail('Starter did not boot');
  } finally {
    child.kill();
    await exit;
  }
}

for (const type of ['react', 'node', 'fullstack']) {
  test(type + ' starter', async (t) => {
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
      await symlink(
        resolve(['express', 'dotenv'].includes(name) ? 'backend' : 'frontend', 'node_modules', name),
        target,
      );
    }
    const vite = resolve('frontend/node_modules/vite/bin/vite.js');
    const dev = type === 'react' ? [vite, '--host', '127.0.0.1', '--port', 'PORT'] : ['server/index.js'];
    assert.equal(manifest.scripts.dev, type === 'react' ? 'vite' : 'node server/index.js');
    await serve(cwd, dev, async (get) => {
      if (type !== 'node') {
        assert.match(files['src/main.tsx'], /<ThemeToggle/);
        assert.match(files['tailwind.config.js'], /darkMode: 'class'/);
        assert.match(files['src/ThemeToggle.tsx'], /prefers-color-scheme/);
        assert.match(files['src/ThemeToggle.tsx'], /liftoff-theme/);
        assert.match(files['src/ThemeToggle.tsx'], /event.source !== parent/);
        assert.match(files['src/ThemeToggle.tsx'], /localStorage.setItem\('site-theme'/);
        assert.match(files['src/ThemeToggle.tsx'], /if \(fixed\) return null/);
        assert.match(await (await get('/')).text(), /src\/main.tsx/);
        assert.equal((await get('/src/App.tsx')).status, 200);
      }
      if (type === 'react') return;
      assert.deepEqual(await (await get('/api/health')).json(), { ok: true });
      assert.equal((await get('/api/missing')).status, 404);
      const post = (name) =>
        get('/api/items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        });
      assert.equal((await post(' ')).status, 400);
      assert.equal((await post('demo')).status, 201);
      assert.equal((await (await get('/api/items')).json())[0].name, 'demo');
    });
    if (type !== 'node') execFileSync(process.execPath, [vite, 'build'], { cwd });
    if (type === 'fullstack')
      await serve(cwd, ['server/index.js', '--production'], async (get) => {
        assert.match(await (await get('/')).text(), /assets\//);
        assert.equal((await (await get('/api/items')).json())[0].name, 'demo');
      });
  });
}

async function account(fetchLocal, email = 'dev@example.test', endpoint = '/register') {
  const response = await fetchLocal(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'long fixture password' }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  assert.match(response.headers.get('set-cookie'), /HttpOnly/);
  return (path, options = {}) => fetchLocal(path, { ...options, headers: { cookie, ...options.headers } });
}

test('sessions protect generation and isolate saved projects by account', async () => {
  await serve(resolve('backend'), ['dist/index.js'], async (get) => {
    const post = (body) => ({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    for (const path of ['/template', '/chat']) assert.equal((await get(path, post({}))).status, 401);
    assert.equal((await get('/projects')).status, 401);
    const first = await account(get);
    const other = await account(get, 'other@example.test');
    const path = '/projects/' + crypto.randomUUID();
    const snapshot = {
      title: 'Portfolio',
      prompt: 'Build a portfolio',
      files: { 'src/App.tsx': 'code' },
      projectType: 'react',
      history: [{ role: 'user', content: 'hello' }],
    };
    const save = (revision) => ({ ...post({ revision, snapshot }), method: 'PUT' });
    assert.equal((await first(path, save(0))).status, 200);
    assert.equal((await other(path)).status, 404);
    assert.equal((await other(path, save(1))).status, 409);
    assert.deepEqual(await (await other('/projects')).json(), []);
    assert.equal((await first(path, save(1))).status, 200);
    assert.equal((await first(path, save(1))).status, 409);
    assert.equal((await first('/logout', post({}))).status, 200);
    assert.equal((await first(path)).status, 401);
    const again = await account(get, 'dev@example.test', '/login');
    assert.deepEqual(await (await again(path)).json(), { revision: 2, snapshot });
    assert.equal((await (await again('/projects')).json())[0].title, 'Portfolio');
    assert.equal((await again('/projects', { headers: { Origin: 'https://other.example' } })).status, 403);
    assert.equal(
      (await get('/login', post({ email: 'dev@example.test', password: 'wrong password' }))).status,
      401,
    );
  });
});

test('projects survive a backend restart and reopening updates recent history', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'liftoff-db-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = join(dir, 'projects.sqlite');
  const paths = ['/projects/' + crypto.randomUUID(), '/projects/' + crypto.randomUUID()];
  await serve(
    resolve('backend'),
    ['dist/index.js'],
    async (get) => {
      const user = await account(get);
      for (const path of paths) {
        const snapshot = {
          title: path,
          prompt: 'plan',
          files: {},
          history: [{ role: 'user', content: 'plan' }],
          projectType: 'auto',
        };
        const result = await user(path, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: 0, snapshot }),
        });
        assert.equal(result.status, 200);
      }
    },
    db,
  );
  await serve(
    resolve('backend'),
    ['dist/index.js'],
    async (get) => {
      const user = await account(get, 'dev@example.test', '/login');
      const restored = await (await user(paths[0])).json();
      assert.equal(restored.snapshot.title, paths[0]);
      assert.deepEqual(
        (await (await user('/projects')).json()).map((row) => row.title),
        paths,
      );
    },
    db,
  );
});

test('template endpoint returns the selected starter without a model call', async () => {
  await serve(resolve('backend'), ['dist/index.js'], async (local) => {
    const get = await account(local);
    for (const projectType of ['react', 'node', 'fullstack']) {
      const response = await get('/template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectType, prompt: 'test' }),
      });
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.projectType, projectType);
      const files = parseBoltArtifact(data.uiPrompts[0]);
      assert.equal('server/api.js' in files, projectType !== 'react');
      assert.equal('src/App.tsx' in files, projectType !== 'node');
      assert.ok(data.prompts.some((prompt) => prompt.includes(data.uiPrompts[0])));
    }
    const bad = await get('/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(bad.status, 400);
  });
});

test('Plan and Ask use independent lightweight system instructions', async () => {
  const { getSystemPrompt } = await import('../backend/dist/prompts.js');
  for (const type of ['react', 'node', 'fullstack']) {
    for (const mode of ['plan', 'ask']) {
      assert.doesNotMatch(
        getSystemPrompt(type, mode),
        /boltArtifact|boltAction|package.json|WebContainer|npm install/,
      );
    }
    assert.match(getSystemPrompt(type, 'plan'), /JSON array/);
    assert.match(getSystemPrompt(type, 'build'), /boltArtifact/);
  }
});

test('chat limits planning at the provider and API boundaries, and reserves files for Build', async () => {
  await serve(
    resolve('backend'),
    ['--import', '../tests/gemini-fixture.mjs', 'dist/index.js'],
    async (local) => {
      const get = await account(local);
      const post = (mode, stream, content, prior = []) =>
        get('/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode,
            stream,
            projectType: 'react',
            messages: [...prior, { role: 'user', content }],
            modifications: { files: { 'App.tsx': 'secret-edit' } },
          }),
        });
      for (const mode of [undefined, 'unknown']) assert.equal((await post(mode, false, 'Hello')).status, 400);
      assert.equal((await post('plan', false, '<boltArtifact>starter')).status, 400);
      const first = await post('plan', false, 'Designer portfolio');
      assert.equal(first.status, 200);
      const { response } = await first.json();
      assert.match(response, /<plan><step>Filter "featured" work<\/step>/);
      const history = [
        { role: 'user', content: 'Designer portfolio' },
        { role: 'model', content: response },
      ];
      const stream = await post('plan', true, 'Add a picture holder', history);
      const events = (await stream.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.ok(events.length > 2);
      assert.ok(events.at(-1).done);
      assert.equal(events.map((event) => event.text).join(''), response);
      const fenced = await post('plan', true, 'Fenced JSON');
      const chunks = (await fenced.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.ok(chunks.at(-1).done);
      assert.equal(chunks.map((event) => event.text).join(''), response);
      assert.equal((await (await post('plan', false, 'Fenced JSON')).json()).response, response);
      assert.match((await (await post('plan', true, 'Empty plan')).json()).error, /empty plan/);
      assert.equal((await post('plan', false, 'Unexpected files')).status, 502);
      const rejected = await (await post('plan', true, 'Unexpected files')).text();
      assert.match(rejected, /"error"/);
      assert.doesNotMatch(rejected, /boltArtifact|source/);
      const build = await post('build', false, 'Build this', history);
      assert.match((await build.json()).response, /boltArtifact/);
    },
  );
});

test('Google sign-in verifies the browser, creates a session and requires explicit password account linking', async () => {
  const origin = 'http://localhost:5173';
  await serve(
    resolve('backend'),
    ['--import', '../tests/google-fixture.mjs', 'dist/index.js'],
    async (get) => {
      const start = async (request = get, link = false) => {
        const result = await request('/auth/google/start', {
          method: 'POST',
          headers: { origin, 'Content-Type': 'application/json' },
          body: JSON.stringify({ link }),
        });
        assert.equal(result.status, 200);
        const cookie = result.headers.get('set-cookie').split(';')[0];
        const url = new URL((await result.json()).url);
        assert.equal(url.hostname, 'accounts.google.com');
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
        const state = url.searchParams.get('state');
        return (code, session = '', valid = true) =>
          get('/auth/google/callback?code=' + code + '&state=' + state, {
            redirect: 'manual',
            headers: { cookie: session + '; ' + (valid ? cookie : '') },
          });
      };
      const complete = await start();
      assert.equal((await complete('new', '', false)).status, 400);
      const success = await complete('new');
      assert.equal(success.headers.get('location'), origin + '/google-result?status=success');
      assert.equal((await complete('new')).status, 400);
      const session = async (res) => {
        const cookie = res.headers
          .getSetCookie()
          .find((s) => s.startsWith('liftoff_session='))
          .split(';')[0];
        return (await (await get('/session', { headers: { cookie } })).json()).user;
      };
      const first = await session(success);
      assert.equal(first.googleLinked, true);
      assert.equal((await session(await (await start())('new'))).id, first.id);
      assert.match((await (await start())('unverified')).headers.get('location'), /status=failed$/);
      const password = await account(get);
      const owner = (await (await password('/session')).json()).user;
      assert.match((await (await start())('existing')).headers.get('location'), /status=link$/);
      const logged = await get('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: owner.email, password: 'long fixture password' }),
      });
      const cookie = logged.headers.get('set-cookie').split(';')[0];
      const link = await start(
        (path, opts) => get(path, { ...opts, headers: { ...opts.headers, cookie } }),
        true,
      );
      assert.equal((await session(await link('existing', cookie))).id, owner.id);
      assert.equal((await session(await (await start())('existing'))).id, owner.id);
    },
    ':memory:',
    {
      GOOGLE_CLIENT_ID: 'test-client',
      GOOGLE_CLIENT_SECRET: 'fixture',
      GOOGLE_REDIRECT_URI: 'http://localhost:3000/auth/google/callback',
    },
  );
});

const jsonPost = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
test('checkpoints, bookmarks, copies and favorites are private and independent', async () => {
  await serve(resolve('backend'), ['dist/index.js'], async (get) => {
    const user = await account(get),
      other = await account(get, 'other@example.test');
    const path = '/projects/' + crypto.randomUUID();
    const save = (revision, source) =>
      user(path, {
        ...jsonPost({
          revision,
          snapshot: {
            prompt: 'hello',
            title: 'Test',
            template: { projectType: 'react' },
            files: { 'src/App.tsx': source },
            history: [{ role: 'user', content: 'hello' }],
            projectType: 'react',
          },
        }),
        method: 'PUT',
      });
    for (const [rev, code] of ['first', 'second', 'second'].entries())
      assert.equal((await save(rev, code)).status, 200);
    const versions = path + '/versions';
    assert.equal((await other(versions + '/1')).status, 404);
    assert.equal((await other(path + '/manage', jsonPost({ action: 'delete' }))).status, 404);
    await user(versions + '/1/bookmark', jsonPost({}));
    assert.deepEqual(
      (await (await user(versions)).json()).map((v) => [v.revision, v.bookmarked]),
      [
        [2, 0],
        [1, 1],
      ],
    );
    assert.equal((await (await user(versions + '/1')).json()).files['src/App.tsx'], 'first');
    const manage = (action) => user(path + '/manage', jsonPost({ action, title: 'New name' }));
    await manage('rename');
    await manage('favorite');
    const item = (await (await user('/projects')).json())[0];
    assert.equal(item.favorite, 1);
    assert.equal(item.title, 'New name');
    const copy = await (await manage('duplicate')).json();
    await manage('delete');
    assert.equal((await user(versions)).status, 404);
    assert.equal((await (await user('/projects/' + copy.id)).json()).snapshot.title, 'Copy of New name');
  });
});
test('email verification and recovery links are single-use and reset invalidates old sessions', async (t) => {
  const { readdir, readFile } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'liftoff-mail-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  async function token(purpose) {
    for (let n = 0; n < 50; n++) {
      for (const name of await readdir(dir)) {
        const value = (await readFile(join(dir, name), 'utf8'))
          .split('#' + purpose + '=')[1]
          ?.trim()
          .split('\n')[0];
        if (value) return value;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.fail('Missing email');
  }
  await serve(
    resolve('backend'),
    ['dist/index.js'],
    async (get) => {
      const user = await account(get);
      assert.equal(
        (await (await user('/profile', jsonPost({ displayName: 'Designer' }))).json()).displayName,
        'Designer',
      );
      assert.equal((await user('/send-verification', jsonPost({}))).status, 200);
      const verify = jsonPost({ token: await token('verify') });
      assert.equal((await get('/verify', verify)).status, 200);
      assert.equal((await get('/verify', verify)).status, 400);
      assert.equal((await (await user('/session')).json()).user.verified, true);
      const email = 'dev@example.test';
      await get('/forgot', jsonPost({ email }));
      const password = 'new password fixture';
      const reset = jsonPost({ token: await token('reset'), password });
      assert.equal((await get('/reset', reset)).status, 200);
      assert.equal((await get('/reset', reset)).status, 400);
      assert.equal((await user('/usage')).status, 401);
      assert.equal((await get('/login', jsonPost({ email, password }))).status, 200);
    },
    ':memory:',
    { MAIL_OUTBOX: dir, SMTP_URL: '' },
  );
});
test('attachments, prompt enhancement and metering respect account limits', async () => {
  await serve(
    resolve('backend'),
    ['--import', '../tests/gemini-fixture.mjs', 'dist/index.js'],
    async (get) => {
      const user = await account(get);
      const plan = (image) =>
        user('/chat', jsonPost({ mode: 'plan', image, messages: [{ role: 'user', content: 'Image plan' }] }));
      assert.equal((await plan('data:image/png;base64,bm90LXBuZw==')).status, 400);
      assert.equal(
        (
          await plan(
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
          )
        ).status,
        200,
      );
      const enhance = jsonPost({ prompt: 'Make a portfolio' });
      assert.equal((await (await user('/enhance', enhance)).json()).prompt, 'Enhanced request');
      assert.equal((await user('/enhance', enhance)).status, 429);
      const stats = await (await user('/usage')).json();
      assert.equal(stats.requests, 2);
      assert.equal(stats.total, 32);
      const other = await account(get, 'other@example.test');
      assert.equal((await other('/enhance', enhance)).status, 200);
    },
    ':memory:',
    { DAILY_AI_REQUESTS: '2' },
  );
});
