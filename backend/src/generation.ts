import type { DatabaseSync } from 'node:sqlite';
import type { Response } from 'express';
import type { GenerateContentResponseUsageMetadata, Part } from '@google/genai';

const daily = Number(process.env.DAILY_AI_REQUESTS) || 100;
const tokens = Number(process.env.DAILY_AI_TOKENS) || 500000;
const perMinute = Number(process.env.AI_REQUESTS_PER_MINUTE) || 12;
export function setupUsage(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS generation_usage (
 id INTEGER PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),started INTEGER NOT NULL,
 kind TEXT NOT NULL,input INTEGER DEFAULT 0,output INTEGER DEFAULT 0,total INTEGER DEFAULT 0,model TEXT);
 CREATE INDEX IF NOT EXISTS usage_owner ON generation_usage(owner,started)`);
}
export function usage(db: DatabaseSync, owner: string) {
  const now = Date.now();
  const today = now - (now % 86400000);
  const row = db
    .prepare(
      'SELECT COUNT(*) requests,COALESCE(SUM(input),0) input,COALESCE(SUM(output),0) output,COALESCE(SUM(total),0) total FROM generation_usage WHERE owner=? AND started>=?',
    )
    .get(owner, today)!;
  return {
    ...row,
    requests: Number(row.requests),
    total: Number(row.total),
    daily,
    tokens,
    resets: today + 86400000,
    breakdown: db
      .prepare(
        'SELECT kind,COUNT(*) requests,SUM(total) total FROM generation_usage WHERE owner=? AND started>=? GROUP BY kind',
      )
      .all(owner, today),
  };
}
export function begin(db: DatabaseSync, res: Response, kind: string, model: string) {
  const owner = res.locals.user.id;
  const now = Date.now();
  const recent = db
    .prepare('SELECT COUNT(*) n FROM generation_usage WHERE owner=? AND started>?')
    .get(owner, now - 60000)!;
  const stats = usage(db, owner);
  if (Number(recent.n) >= perMinute || Number(stats.requests) >= daily || Number(stats.total) >= tokens) {
    res
      .status(429)
      .json({
        error:
          Number(recent.n) >= perMinute
            ? 'Generation rate limit reached. Try again in a minute.'
            : 'Daily AI allowance reached. Check Usage for your reset time.',
      });
    return;
  }
  const id = db
    .prepare('INSERT INTO generation_usage(owner,started,kind,model) VALUES(?,?,?,?)')
    .run(owner, now, kind, model).lastInsertRowid;
  return (metadata?: GenerateContentResponseUsageMetadata) => {
    if (!metadata) return;
    const input = metadata.promptTokenCount ?? 0;
    const total =
      metadata.totalTokenCount ??
      input + (metadata.candidatesTokenCount ?? 0) + (metadata.thoughtsTokenCount ?? 0);
    db.prepare('UPDATE generation_usage SET input=?,output=?,total=? WHERE id=?').run(
      input,
      Math.max(0, total - input),
      total,
      id,
    );
  };
}
export function imagePart(value: unknown): Part | undefined {
  if (typeof value !== 'string' || value.length > 2800000) return;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return;
  const bytes = Buffer.from(match[2]!, 'base64');
  const type =
    bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      ? 'png'
      : bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'jpeg'
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
          ? 'webp'
          : '';
  if (type !== match[1] || bytes.length > 2 * 1024 * 1024) return;
  return { inlineData: { mimeType: 'image/' + type, data: match[2]! } };
}
