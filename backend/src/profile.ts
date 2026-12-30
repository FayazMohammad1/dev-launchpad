import type { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import nodemailer from 'nodemailer';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export function profiles(db: DatabaseSync, filename: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS profiles(owner TEXT PRIMARY KEY REFERENCES users(id), displayName TEXT DEFAULT '',avatar TEXT DEFAULT '',verified INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS mail_links(digest TEXT PRIMARY KEY,owner TEXT REFERENCES users(id),purpose TEXT,expires INTEGER,UNIQUE(owner,purpose));
 INSERT OR IGNORE INTO profiles(owner,verified) SELECT owner,1 FROM google_accounts;`);
  const smtp =
    process.env.SMTP_URL && process.env.MAIL_FROM ? nodemailer.createTransport(process.env.SMTP_URL) : null;
  const outbox =
    process.env.NODE_ENV === 'production'
      ? ''
      : process.env.MAIL_OUTBOX || (filename === ':memory:' ? '' : join(dirname(filename), 'mail'));
  const origin = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173').split(',')[0]!.trim();
  function get(id: string) {
    const row = db
      .prepare(
        `SELECT id,email,salt<>'' AS hasPassword,EXISTS(SELECT 1 FROM google_accounts WHERE owner=id) AS googleLinked,displayName,verified,avatar FROM users LEFT JOIN profiles ON owner=id WHERE id=?`,
      )
      .get(id)!;
    return {
      ...row,
      googleLinked: !!row.googleLinked,
      hasPassword: !!row.hasPassword,
      verified: !!row.verified,
    };
  }
  async function send(id: string, email: string, purpose: 'verify' | 'reset') {
    const token = randomBytes(32).toString('hex');
    const verify = purpose === 'verify';
    const subject = verify ? 'Verify your Liftoff email' : 'Reset your Liftoff password';
    const text =
      subject +
      ' within ' +
      (verify ? '24 hours' : '30 minutes') +
      '\n' +
      new URL('/#' + purpose + '=' + token, origin).href +
      '\nIf you did not request this, ignore this message.';
    db.prepare('INSERT OR REPLACE INTO mail_links VALUES(?,?,?,?)').run(
      hash(token),
      id,
      purpose,
      Date.now() + (verify ? 1440 : 30) * 60000,
    );
    if (smtp)
      await smtp.sendMail({ from: process.env.MAIL_FROM!, to: { address: email, name: '' }, subject, text });
    else if (outbox) {
      await mkdir(outbox, { recursive: true, mode: 0o700 });
      await writeFile(join(outbox, hash(token) + '.txt'), email + '\n' + text, { mode: 0o600 });
    }
  }
  function link(token: unknown, purpose: string, consume = false) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return;
    const query = consume
      ? 'DELETE FROM mail_links WHERE digest=? AND purpose=? AND expires>? RETURNING owner'
      : 'SELECT owner FROM mail_links WHERE digest=? AND purpose=? AND expires>?';
    return db.prepare(query).get(hash(token), purpose, Date.now())?.owner as string | undefined;
  }
  return { get, send, link, enabled: !!(smtp || outbox), local: !!(!smtp && outbox) };
}
