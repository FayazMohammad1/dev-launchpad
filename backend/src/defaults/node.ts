import { artifact, gitignore } from './artifact.js';

export const nodeFiles = {
  '.gitignore': gitignore,
  '.env.example': 'PORT=3000',
  'package.json': JSON.stringify(
    {
      name: 'launchpad-api',
      private: true,
      type: 'module',
      scripts: { dev: 'node server/index.js', start: 'node server/index.js' },
      dependencies: { express: '^5.2.1', dotenv: '^17.2.3' },
    },
    null,
    2,
  ),
  'server/api.js': `import { Router } from 'express';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const api = Router();
const file = '.data/store.json';
mkdirSync('.data', { recursive: true });
if (!existsSync(file)) writeFileSync(file, JSON.stringify({ items: [] }));
const read = () => JSON.parse(readFileSync(file, 'utf8'));

api.get('/health', (_, res) => res.json({ ok: true }));
api.get('/items', (_, res) => res.json(read().items));
api.post('/items', (req, res) => {
  const name = req.body?.name;
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Name is required' });
  }
  const data = read();
  const item = { id: randomUUID(), name: name.trim() };
  data.items.push(item);
  writeFileSync(file, JSON.stringify(data, null, 2));
  res.status(201).json(item);
});

export default api;
`,
  'server/index.js': `import 'dotenv/config';
import express from 'express';
import api from './api.js';

const app = express();
app.use(express.json());
app.use('/api', api);
app.use('/api', (_, res) => res.status(404).json({ error: 'Unknown endpoint' }));
app.get('/', (_, res) => res.json({
  service: 'Launchpad API',
  description: 'Browse and create items in this workspace.',
  endpoints: [
    { method: 'GET', path: '/api/health', description: 'Check service health' },
    { method: 'GET', path: '/api/items', description: 'List all items' },
    { method: 'POST', path: '/api/items', description: 'Create an item', body: { name: 'Example' } }
  ]
}));

app.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('API ready'));
`,
};

export const basePrompt = artifact(nodeFiles);
