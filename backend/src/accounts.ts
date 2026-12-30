import { setupUsage, usage } from './generation.js';
import { profiles } from './profile.js';
import { projects } from './projects.js';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { googleAuth, googleEnabled } from './google.js';

const filename = process.env.LIFTOFF_DB || fileURLToPath(new URL('../.data/liftoff.sqlite', import.meta.url));
if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(filename);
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

setupUsage(db);
const profile = profiles(db, filename);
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
  const session = db
    .prepare('SELECT owner FROM sessions WHERE digest=? AND expires>?')
    .get(res.locals.digest, Date.now());
  if (session) res.locals.user = profile.get(String(session.owner));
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
  } else if (
    !existing ||
    !existing.salt ||
    !db.prepare('SELECT 1 FROM users WHERE id=? AND salt=?').get(id, salt) ||
    !timingSafeEqual(existing.password as Uint8Array, key)
  ) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  startSession(res, id);
  res.json({
    user: profile.get(id),
  });
});

function startSession(res: express.Response, id: string) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires<=? OR digest=?').run(Date.now(), res.locals.digest);
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, Date.now() + week);
  res.cookie(cookieName, token, { ...cookie, maxAge: week });
}

accounts.use('/auth/google', googleAuth(db, cookie, startSession));

const invalidLink = { error: 'This link is invalid or expired. Request another link.' };
accounts.post(['/forgot', '/verify', '/reset', '/send-verification', '/password'], (req, res, next) => {
  const key = req.path + req.ip;
  const count = attempts.get(key) || 0;
  if (count >= 8 || hashing >= 3)
    return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  attempts.set(key, count + 1);
  next();
});
accounts.post('/forgot', (req, res) => {
  if (!profile.enabled) return res.status(503).json({ error: 'Email delivery is not configured.' });
  const email = String(req.body?.email ?? '')
    .trim()
    .toLowerCase();
  const row = db.prepare("SELECT id FROM users WHERE email=? AND salt<>''").get(email);
  if (row)
    void profile
      .send(String(row.id), email, 'reset')
      .catch(() => console.error('Password email delivery failed'));
  res.json({ local: profile.local });
});
accounts.post('/verify', (req, res) => {
  const id = profile.link(req.body?.token, 'verify', true);
  if (!id) return res.status(400).json(invalidLink);
  db.prepare(
    'INSERT INTO profiles(owner,verified) VALUES(?,1) ON CONFLICT(owner) DO UPDATE SET verified=1',
  ).run(id);
  res.json({ ok: true });
});
async function password(req: express.Request, res: express.Response) {
  const reset = req.path === '/reset';
  const { token, password, current } = req.body || {};
  const id = reset ? profile.link(token, 'reset') : res.locals.user.id;
  if (!id) return res.status(400).json(invalidLink);
  if (typeof password !== 'string' || password.length < 12 || password.length > 256)
    return res.status(400).json({ error: 'Use 12–256 characters.' });
  const row = db.prepare('SELECT salt,password FROM users WHERE id=?').get(id)!;
  hashing++;
  try {
    if (
      !reset &&
      (!row.salt ||
        typeof current !== 'string' ||
        current.length > 256 ||
        !timingSafeEqual(row.password as Uint8Array, await derive(current, String(row.salt))))
    )
      return res.status(400).json({ error: 'Incorrect current password.' });
    const salt = randomBytes(16).toString('hex');
    const key = await derive(password, salt);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (
        (reset && !profile.link(token, 'reset', true)) ||
        !db.prepare('UPDATE users SET salt=?,password=? WHERE id=? AND salt=?').run(salt, key, id, row.salt!)
          .changes
      ) {
        db.exec('ROLLBACK');
        return res.status(400).json(invalidLink);
      }
      db.prepare("DELETE FROM mail_links WHERE owner=? AND purpose='reset'").run(id);
      db.prepare('DELETE FROM sessions WHERE owner=? AND digest<>?').run(id, reset ? '' : res.locals.digest);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.json({ ok: true });
  } finally {
    hashing--;
  }
}
accounts.post('/reset', password);
// All subsequent routes, including template selection and Gemini, require a session.
accounts.use((req, res, next) => {
  if (!res.locals.user) return res.status(401).json({ error: 'Sign in to continue.' });
  if (req.get('X-Liftoff-User') && req.get('X-Liftoff-User') !== res.locals.user.id)
    return res.status(403).json({ error: 'Account changed. Sign back into the original account.' });
  next();
});
accounts.get('/usage', (_req, res) => res.json(usage(db, res.locals.user.id)));
accounts.use('/projects', projects(db));

accounts.post('/password', password);
accounts.post('/profile', (req, res) => {
  const name = req.body?.displayName;
  if (typeof name !== 'string' || name.trim().length > 60)
    return res.status(400).json({ error: 'Choose a name up to 60 characters.' });
  const id = res.locals.user.id;
  db.prepare(
    'INSERT INTO profiles(owner,displayName) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET displayName=excluded.displayName',
  ).run(id, name.trim());
  res.json(profile.get(id));
});
accounts.post('/send-verification', async (_req, res) => {
  if (!profile.enabled) return res.status(503).json({ error: 'Email delivery is not configured.' });
  const { id, email, verified } = res.locals.user;
  try {
    if (!verified) await profile.send(id, email, 'verify');
    res.json({ local: profile.local });
  } catch {
    res.status(502).json({ error: 'Email delivery failed. Please try again.' });
  }
});
