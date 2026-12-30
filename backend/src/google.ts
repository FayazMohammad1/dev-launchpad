import { randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';

const {
  GOOGLE_CLIENT_ID: clientId,
  GOOGLE_CLIENT_SECRET: clientSecret,
  GOOGLE_REDIRECT_URI: redirectUri,
} = process.env;
export const googleEnabled = !!(clientId && clientSecret && redirectUri);
const client = new OAuth2Client(clientId, clientSecret, redirectUri);
const stateCookie = 'liftoff_google';
const lifetime = 10 * 60 * 1000;

export function googleAuth(
  db: DatabaseSync,
  cookie: express.CookieOptions,
  startSession: (res: express.Response, id: string) => void,
) {
  const router = express.Router();
  const attempts = new Map<
    string,
    { origin: string; verifier: string; browser: string; expires: number; owner?: string; expected?: string }
  >();
  setInterval(() => {
    for (const [key, value] of attempts) if (value.expires <= Date.now()) attempts.delete(key);
  }, 60000).unref();

  router.post('/start', async (req, res) => {
    if (!googleEnabled) return res.status(503).json({ error: 'Google sign-in is not configured.' });
    // The app's origin middleware checks this against FRONTEND_ORIGIN.
    const origin = req.headers.origin;
    if (
      !origin ||
      (new URL(origin).hostname !== new URL(redirectUri!).hostname &&
        ['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
    )
      return res.status(400).json({ error: 'Open Liftoff using the same hostname as the Google callback.' });
    if (req.body?.link && !res.locals.user)
      return res.status(401).json({ error: 'Sign in before linking Google.' });
    if (attempts.size >= 1000)
      return res.status(429).json({ error: 'Please try Google sign-in again later.' });
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    const state = randomBytes(32).toString('hex');
    const browser = randomBytes(32).toString('hex');
    attempts.set(state, {
      origin,
      verifier: codeVerifier,
      browser,
      expires: Date.now() + lifetime,
      owner: req.body?.link ? res.locals.user.id : undefined,
      expected: typeof req.body?.expected === 'string' ? req.body.expected : undefined,
    });
    res.cookie(stateCookie, browser, { ...cookie, maxAge: lifetime });
    res.json({
      url: client.generateAuthUrl({
        scope: ['openid', 'email', 'profile'],
        prompt: 'select_account',
        state,
        code_challenge: codeChallenge!,
        code_challenge_method: CodeChallengeMethod.S256,
      }),
    });
  });
  router.get('/callback', async (req, res) => {
    res.set('Referrer-Policy', 'no-referrer');
    const state = String(req.query.state || '');
    const attempt = attempts.get(state);
    if (
      !attempt ||
      attempt.expires <= Date.now() ||
      !req.headers.cookie?.split(/;\s*/).includes(stateCookie + '=' + attempt.browser)
    )
      return res
        .status(400)
        .type('text')
        .send('Google sign-in expired. Close this tab and try again from Liftoff.');
    attempts.delete(state);
    res.clearCookie(stateCookie, cookie);
    const finish = (result: string) => res.redirect(303, attempt.origin + '/google-result?status=' + result);
    if (typeof req.query.code !== 'string') return finish('cancelled');
    try {
      const { tokens } = await client.getToken({ code: req.query.code, codeVerifier: attempt.verifier });
      if (!tokens.id_token) return finish('failed');
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId! });
      const profile = ticket.getPayload();
      if (!profile?.sub || profile.email_verified !== true || !profile.email) return finish('failed');
      const email = profile.email.toLowerCase();
      const linked = db.prepare('SELECT owner FROM google_accounts WHERE subject=?').get(profile.sub);
      let id = linked?.owner as string | undefined;
      if (attempt.owner) {
        if (
          attempt.owner !== res.locals.user?.id ||
          res.locals.user.email !== email ||
          (id && id !== attempt.owner)
        )
          return finish('mismatch');
        id = attempt.owner;
        if (
          !linked &&
          !db.prepare('INSERT OR IGNORE INTO google_accounts VALUES(?,?)').run(profile.sub, id).changes
        )
          return finish('mismatch');
      } else {
        if (attempt.expected && id !== attempt.expected) return finish('mismatch');
        if (!id) {
          if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return finish('link');
          id = randomUUID();
          db.exec('BEGIN IMMEDIATE');
          try {
            // Empty salt disables password authentication for Google-only accounts.
            db.prepare("INSERT INTO users VALUES(?,?,'',X'')").run(id, email);
            db.prepare('INSERT INTO google_accounts VALUES(?,?)').run(profile.sub, id);
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        }
      }
      const avatar =
        profile.picture && /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(profile.picture)
          ? profile.picture
          : '';
      if (db.prepare('SELECT 1 FROM users WHERE id=? AND email=?').get(id, email))
        db.prepare(
          'INSERT INTO profiles(owner,verified,avatar) VALUES(?,1,?) ON CONFLICT(owner) DO UPDATE SET verified=1,avatar=excluded.avatar',
        ).run(id, avatar);
      startSession(res, id);
      return finish(attempt.owner ? 'linked' : 'success');
    } catch {
      // OAuth client errors may include credentials and authorization codes.
      return finish('failed');
    }
  });
  return router;
}
