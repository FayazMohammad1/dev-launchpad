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

import { describe as describeMessage, readChat } from '../frontend/src/lib/chat.ts';
import { tablesFor } from '../frontend/src/lib/tables.ts';

test('streaming shows completed files before the summary and tolerates split chunks', async () => {
  const parts = [
    '<plan><step filePath="src/App.tsx">Build menu</step></plan><boltArtifact>',
    '<boltAction type="file" filePath="src/App.tsx">export default App;</boltAction>',
    '</boltArtifact><summary>Added a menu</summary><keyFeatures><feature>Choose a dish</feature></keyFeatures>',
  ];
  const encoded = [...parts.map(text => JSON.stringify({ text })), '{"done":true}'].join('\n');
  const response = new Response(new ReadableStream({ start(controller) {
    for (let i=0; i<encoded.length; i+=13) controller.enqueue(new TextEncoder().encode(encoded.slice(i,i+13)));
    controller.close();
  }}), { headers: { 'Content-Type': 'application/x-ndjson' } });
  const states = [];
  const result = await readChat(response, value => states.push(describeMessage(value)));
  assert.deepEqual(states[0].steps, [{ title: 'Build menu', path: 'src/App.tsx' }]);
  assert.deepEqual(states[0].files, []);
  assert.deepEqual(states[1].files, ['src/App.tsx']);
  assert.equal(describeMessage(result).summary, 'Added a menu');
  assert.deepEqual(describeMessage(result).features, ['Choose a dish']);
  assert.equal(describeMessage('An answer without files.').intro, 'An answer without files.');
});

test('an interrupted stream never returns a partial artifact', async () => {
  const response = new Response('{"text":"<boltArtifact>"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
  await assert.rejects(readChat(response, () => {}), /interrupted/);
});

test('record collections show as tables, other JSON stays available as raw data', () => {
  const tables = tablesFor({ items: [{ id: 1 }, { id: 2, note: 'new' }], empty: [], tags: ['red'] });
  assert.equal(tables.length, 2);
  assert.deepEqual(tables[0].columns, ['id', 'note']);
  assert.equal(tables[1].rows.length, 0);
  assert.equal(tablesFor([{ amount: 1 }])[0].name, 'Records');
  assert.deepEqual(tablesFor({ status: 'active' }), []);
  assert.deepEqual(tablesFor(null), []);
});

import { normalizeMarkdown } from '../frontend/src/lib/chat.ts';
import { readIndex, prepareRequest } from '../frontend/src/lib/apiExplorer.ts';

test('escaped reply formatting is restored without altering code', () => {
  assert.equal(normalizeMarkdown('\\### 1. \\*\\*Overview\\*\\*\n\\* \\*\\*Read\\*\\* \\`GET /\\`'),
    '### 1. **Overview**\n* **Read** `GET /`');
  assert.equal(normalizeMarkdown('### Example\n`a\\*b`'), '### Example\n`a\\*b`');
  assert.equal(describeMessage('<boltArtifact></boltArtifact><summary>Created a').summary,'Created a');
});

test('stream exposes partial prose before the response is closed', async () => {
  const {promise, resolve} = Promise.withResolvers();
  let writer;
  const stream = new ReadableStream({start(controller) {writer = controller;}});
  const response = new Response(stream,{headers:{'Content-Type':'application/x-ndjson'}});
  const result = readChat(response,resolve);
  writer.enqueue(new TextEncoder().encode('{"text":"First"}\n'));
  assert.equal(await promise,'First');
  writer.enqueue(new TextEncoder().encode('{"text":" part"}\n{"done":true}\n'));
  writer.close();
  assert.equal(await result,'First part');
});

test('nested endpoint indexes, legacy routes and JSON examples are usable', () => {
  const docs = readIndex(JSON.stringify({
    service: 'Inventory',
    endpoints: {warehouses:{list:{method:'GET',path:'/api/warehouses',query:{name:'Main Hall'}},
      create:{method:'post', path:'/api/warehouses', body:{name:'West'}}}},
    routes: ['GET /api/health', 'POST /api/items {"name":"Example"}'],
  }));
  assert.equal(docs.endpoints.length,4);
  assert.equal(docs.endpoints[0].path,'/api/warehouses?name=Main+Hall');
  assert.equal(docs.endpoints[1].method,'POST');
  assert.equal(JSON.parse(docs.endpoints[1].body).name,'West');
  assert.equal(JSON.parse(docs.endpoints[3].body).name,'Example');
});

test('API explorer rejects invalid inputs before making a request', () => {
  for (const path of ['//example.org','https://example.org','/api/:id','/api/{item}']) {
    assert.throws(()=>prepareRequest('GET',path,'',''));
  }
  assert.throws(()=>prepareRequest('POST','/items','{bad',''), /Invalid JSON/);
  assert.throws(()=>prepareRequest('GET','/items','','{"Host":"other"}'), /headers/);
  assert.equal(prepareRequest('GET','/items?limit=2','ignored','').body,'');
});

import { chatMessages, discussionText, hasOpenPlan } from '../frontend/src/lib/chat.ts';

test('planning keeps revisions and questions without sending or applying implementation output', () => {
  const plan = 'Portfolio<plan><step>Add filters</step></plan>';
  const artifact = '<boltArtifact><boltAction type="file" filePath="App.tsx">source</boltAction></boltArtifact>';
  const history = [
    { role: 'user', mode: 'plan', content: 'Design a portfolio' },
    { role: 'model', mode: 'plan', content: plan + artifact },
    { role: 'user', mode: 'plan', content: 'Add contact details' },
    { role: 'model', mode: 'plan', content: 'Include contact details' },
    { role: 'user', mode: 'ask', content: 'Which color?' },
    { role: 'model', mode: 'ask', content: 'Lavender' },
  ];
  assert.equal(discussionText(plan + artifact, 'plan'), plan);
  assert.equal(hasOpenPlan(history), true);
  for (const mode of ['ask', 'plan']) {
    const messages = chatMessages(history, mode, ['starter']);
    assert.equal(messages.length, history.length);
    assert.equal(messages[1].content, plan);
  }
  const build = chatMessages([...history, { role: 'user', content: 'Build this' }], 'build', ['starter']);
  assert.deepEqual(build.map(m => m.content), [
    'starter', 'Design a portfolio', plan, 'Add contact details', 'Include contact details',
    'Which color?', 'Lavender', 'Build this',
  ]);
  history.push({ role: 'model', mode: 'build', content: artifact + '<summary>Created filters</summary>' });
  assert.equal(hasOpenPlan(history), false);
  assert.equal(chatMessages(history, 'plan', ['starter']).at(-1).content, 'Created filters\nApp.tsx');
  assert.ok(chatMessages(history, 'build').at(-1).content.includes(artifact));
});

import {conversation,compactReply} from '../frontend/src/lib/context.ts';
test('follow-ups use fresh source and local dependencies, keeping plan requests small',()=>{
 const artifact='<boltArtifact><boltAction type="file" filePath="src/Hero.tsx">stale source</boltAction></boltArtifact><summary>Added a profile</summary>';
 const files={'src/Hero.tsx':"import data from './people'; // current source",'src/people.ts':'local dependency','.env':'sensitive','.data/store.json':'private records','package-lock.json':'lockfile'};
 const messages=[{role:'user',content:'Portfolio'},{role:'model',mode:'build',content:artifact},{role:'user',content:'Explain Hero'}];
 const context=mode=>JSON.stringify(conversation(messages,mode,files,['starter'],false));
 assert.doesNotMatch(compactReply(artifact),/stale/);
 assert.doesNotMatch(context('plan'),/source|dependency|starter|Hero.tsx/);
 for(const mode of ['ask','build']){
 assert.match(context(mode),/current source/);
 assert.match(context(mode),/local dependency/);
 assert.doesNotMatch(context(mode),/stale source|starter|sensitive|lockfile|private records/);
 }
 assert.throws(()=>parseBoltArtifact('<boltArtifact><boltAction type="file" filePath="a">unfinished</boltArtifact>'));
});

import {diagnostic} from '../frontend/src/lib/diagnostics.ts';
test('repair diagnostics remove query parameters, credentials and host names',()=>{
 const output=diagnostic('GET https://internal.test/api/data?key=danger\nAuthorization: Bearer danger\n"password":"danger"\nError missing import');
 assert.doesNotMatch(output,/danger|internal.test/);
 assert.match(output,/missing import/);
});
