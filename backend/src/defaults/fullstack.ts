import { artifact } from './artifact.js';
import { nodeFiles } from './node.js';
import { reactFiles } from './react.js';

const client = JSON.parse(reactFiles['package.json']);
const server = JSON.parse(nodeFiles['package.json']);

export const basePrompt = artifact({
  ...reactFiles,
  ...nodeFiles,
  'package.json': JSON.stringify({
    ...client, name: 'launchpad-fullstack',
    scripts: { ...client.scripts, dev: server.scripts.dev, start: 'node server/index.js --production', preview: 'npm start' },
    dependencies: { ...client.dependencies, ...server.dependencies },
  }, null, 2),
  'server/index.js': `import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import api from './api.js';

const app = express();
const http = createServer(app);
app.use('/api', express.json(), api);
app.use('/api', (_, res) => res.status(404).json({ error: 'Unknown endpoint' }));

if (process.argv.includes('--production')) {
  app.use(express.static('dist'));
  app.get('/{*path}', (_, res) => res.sendFile(resolve('dist/index.html')));
} else {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({
    server: {
      middlewareMode: true,
      hmr: { server: http },
      fs: { deny: ['**/.env*', '**/.git/**', '**/.data/**', '**/server/**', '**/*.{crt,pem}'] }
    }
  });
  app.use(vite.middlewares);
}

http.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('App ready'));
`,
  'src/App.tsx': `import { useEffect, useState } from 'react';

export default function App() {
  const [items, setItems] = useState<{id: string; name: string}[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    fetch('/api/items').then(res => {
      if (!res.ok) throw new Error('Could not load items');
      return res.json();
    }).then(setItems).catch(() => setError('Could not load items'));
  }, []);

  return <main className="mx-auto max-w-xl p-8">
    <h1 className="text-2xl font-bold">Items</h1>
    <form className="my-4 flex gap-2" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const name = new FormData(form).get('name');
      try {
        const res = await fetch('/api/items', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name })
        });
        if (!res.ok) throw new Error();
        const item = await res.json();
        setItems(previous => [...previous, item]);
        form.reset();
        setError('');
      } catch { setError('Could not save item'); }
    }}>
      <input className="border p-2 dark:bg-slate-800 dark:border-slate-600" required name="name" aria-label="Item name" />
      <button className="rounded bg-blue-600 px-4 text-white">Add item</button>
    </form>
    {error && <p role="alert">{error}</p>}
    <ul>{items.map(item => <li key={item.id}>{item.name}</li>)}</ul>
  </main>;
}
`,
});
