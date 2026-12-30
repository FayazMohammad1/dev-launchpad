import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { googleAuth, googleEnabled } from './google.js';

const filename = process.env.LIFTOFF_DB || fileURLToPath(new URL('../.data/liftoff.sqlite', import.meta.url));
if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(filename);
db.exec(`
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS google_accounts (
    subject TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
    kind TEXT NOT NULL, opened INTEGER NOT NULL, revision INTEGER NOT NULL, snapshot TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS recent ON projects(owner, opened DESC);
`);

const week = 7 * 86400000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const cookieName = 'liftoff_session';
const cookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
};
const attempts = new Map<string, number>();
setInterval(() => attempts.clear(), 15 * 60000).unref();
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}

export const accounts = express.Router();
accounts.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const token = req.headers.cookie
    ?.split(/;\s*/)
    .find((item) => item.startsWith(cookieName + '='))
    ?.split('=')[1];
  res.locals.digest = digest(token || '');
  res.locals.user = db
    .prepare(
      'SELECT id,email, EXISTS(SELECT 1 FROM google_accounts WHERE owner=users.id) AS googleLinked FROM users JOIN sessions ON owner=id WHERE digest=? AND expires>?',
    )
    .get(res.locals.digest, Date.now());
  if (res.locals.user) res.locals.user.googleLinked = Boolean(res.locals.user.googleLinked);
  next();
});
accounts.get('/session', (_req, res) => res.json({ user: res.locals.user ?? null, googleEnabled }));
accounts.post('/logout', (_req, res) => {
  db.prepare('DELETE FROM sessions WHERE digest=?').run(res.locals.digest);
  res.clearCookie(cookieName, cookie).json({ user: null });
});

let hashing = 0;
accounts.post(['/register', '/login'], async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = req.body?.password;
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== 'string' ||
    password.length < 12 ||
    password.length > 256
  )
    return res.status(400).json({ error: 'Enter a valid email and a password of 12–256 characters.' });
  const ip = req.ip || 'local';
  const count = attempts.get(ip) || 0;
  if (count >= 20 || hashing >= 3)
    return res.status(429).json({ error: 'Too many sign-in attempts. Please try again later.' });
  attempts.set(ip, count + 1);
  const register = req.path === '/register';
  const existing = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const salt = !register && existing ? String(existing.salt) : randomBytes(16).toString('hex');
  hashing++;
  const key = await derive(password, salt).finally(() => hashing--);
  const id = register ? randomUUID() : String(existing?.id);
  if (register) {
    if (!db.prepare('INSERT OR IGNORE INTO users VALUES(?,?,?,?)').run(id, email, salt, key).changes)
      return res.status(409).json({ error: 'This email is already registered. Sign in instead.' });
  } else if (!existing || !existing.salt || !timingSafeEqual(existing.password as Uint8Array, key)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  startSession(res, id);
  res.json({
    user: { id, email, googleLinked: !!db.prepare('SELECT 1 FROM google_accounts WHERE owner=?').get(id) },
  });
});

function startSession(res: express.Response, id: string) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires<=? OR digest=?').run(Date.now(), res.locals.digest);
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, Date.now() + week);
  res.cookie(cookieName, token, { ...cookie, maxAge: week });
}

accounts.use('/auth/google', googleAuth(db, cookie, startSession));

// All subsequent routes, including template selection and Gemini, require a session.
accounts.use((req, res, next) => {
  if (!res.locals.user) return res.status(401).json({ error: 'Sign in to continue.' });
  if (req.get('X-Liftoff-User') && req.get('X-Liftoff-User') !== res.locals.user.id)
    return res.status(403).json({ error: 'Account changed. Sign back into the original account.' });
  next();
});
accounts.get('/projects', (_req, res) => {
  res.json(
    db
      .prepare('SELECT id,title,kind,opened FROM projects WHERE owner=? ORDER BY opened DESC')
      .all(res.locals.user.id),
  );
});
accounts.get('/projects/:id', (req, res) => {
  const row = db
    .prepare('UPDATE projects SET opened=? WHERE id=? AND owner=? RETURNING revision,snapshot')
    .get(Date.now(), req.params.id, res.locals.user.id);
  if (!row) return res.status(404).json({ error: 'This project is unavailable for this account.' });
  res.json({ revision: row.revision, snapshot: JSON.parse(String(row.snapshot)) });
});
accounts.put('/projects/:id', (req, res) => {
  const { revision, snapshot } = req.body || {};
  const { title, projectType, files, history } = snapshot || {};
  if (
    !/^[0-9a-f-]{36}$/.test(req.params.id) ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof title !== 'string' ||
    !title.trim() ||
    typeof snapshot.prompt !== 'string' ||
    !['auto', 'node', 'react', 'fullstack'].includes(projectType) ||
    !files ||
    typeof files !== 'object' ||
    Array.isArray(files) ||
    Object.values(files).some((value) => typeof value !== 'string') ||
    !Array.isArray(history) ||
    !history.length ||
    history.some((m) => !['user', 'model'].includes(m?.role) || typeof m.content !== 'string')
  )
    return res.status(400).json({ error: 'Invalid project data.' });
  const values = [
    title.slice(0, 120),
    snapshot.template ? projectType : 'auto',
    Date.now(),
    revision + 1,
    JSON.stringify(snapshot),
    req.params.id,
    res.locals.user.id,
  ];
  const result =
    revision === 0
      ? db
          .prepare(
            'INSERT OR IGNORE INTO projects(title,kind,opened,revision,snapshot,id,owner) VALUES(?,?,?,?,?,?,?)',
          )
          .run(...values)
      : db
          .prepare(
            'UPDATE projects SET title=?,kind=?,opened=?,revision=?,snapshot=? WHERE id=? AND owner=? AND revision=?',
          )
          .run(...values, revision);
  if (!result.changes)
    return res
      .status(409)
      .json({ error: 'Another tab changed this project. Download your edits before reloading.' });
  res.json({ revision: revision + 1 });
});
