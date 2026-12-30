import { useEffect, useState } from 'react';
import { api, type User } from '../lib/account';
import { messageFor } from '../lib/errors';
import { Modal } from './Versions';
import { GoogleSignIn } from './GoogleSignIn';

type Usage = {
  requests: number;
  daily: number;
  total: number;
  tokens: number;
  resets: number;
  breakdown: { kind: string; requests: number; total: number }[];
};
export function Profile({
  user,
  update,
  close,
  google,
}: {
  user: User;
  update: (u: User) => void;
  close: () => void;
  google: boolean;
}) {
  const [stats, setStats] = useState<Usage>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Usage>('/usage', undefined, user.id)
      .then(setStats)
      .catch((e) => setNote(messageFor(e)));
  }, [user.id]);
  async function save(path: string, form?: HTMLFormElement) {
    setBusy(true);
    setNote('');
    try {
      const body = form ? Object.fromEntries(new FormData(form)) : {};
      if (path === '/profile') {
        update(await api<User>(path, body, user.id));
        setNote('Profile saved.');
      } else if (path === '/password') {
        await api(path, body, user.id);
        form?.reset();
        setNote('Password changed. Other sessions were signed out.');
      } else {
        const result = await api<{ local: boolean }>(path, body, user.id);
        setNote(
          result.local
            ? 'Open your verification link in backend/.data/mail.'
            : 'Check your inbox for a verification link.',
        );
      }
    } catch (e) {
      setNote(messageFor(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Account & usage" close={close}>
      <section className="preferences">
        <p>
          {user.email} · {user.verified ? 'Verified' : 'Unverified'}
        </p>
        {!user.verified && (
          <button className="btn outline" disabled={busy} onClick={() => save('/send-verification')}>
            Send verification link
          </button>
        )}
        {google && !user.googleLinked && <GoogleSignIn link expected={user.id} />}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save('/profile', e.currentTarget);
          }}
        >
          <label>
            Display name
            <input name="displayName" maxLength={60} defaultValue={user.displayName || ''} />
          </label>
          <button className="btn outline" disabled={busy}>
            Save name
          </button>
        </form>
        {user.hasPassword && (
          <details>
            <summary>Change password</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save('/password', e.currentTarget);
              }}
            >
              <label>
                Current password
                <input type="password" name="current" required autoComplete="current-password" />
              </label>
              <NewPassword />
              <button className="btn outline" disabled={busy}>
                Update password
              </button>
            </form>
          </details>
        )}
        <p role="status">{note}</p>
        {stats && (
          <>
            <h3>Today’s AI usage</h3>
            <p>
              {stats.requests} / {stats.daily} requests · {stats.total.toLocaleString()} /{' '}
              {stats.tokens.toLocaleString()} tokens
            </p>
            <progress value={stats.total} max={stats.tokens} />
            {stats.breakdown.map((item) => (
              <p key={item.kind}>
                {item.kind} · {item.requests} requests · {item.total.toLocaleString()} tokens
              </p>
            ))}
            <small>Resets at {new Date(stats.resets).toLocaleString()}</small>
          </>
        )}
      </section>
    </Modal>
  );
}
function NewPassword() {
  return (
    <label>
      New password
      <input
        type="password"
        name="password"
        required
        minLength={12}
        maxLength={256}
        placeholder="At least 12 characters"
        autoComplete="new-password"
      />
    </label>
  );
}
export function AccountAction({ action, close }: { action: string; close: () => void }) {
  const [path, token] = action.slice(1).split('=');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const reset = path === 'reset';
  const title = reset ? 'Reset password' : 'Verify email';
  return (
    <Modal title={title} close={close}>
      {done ? (
        <>
          <p>{reset ? 'Password reset. Sign in again.' : 'Your email is verified.'}</p>
          <button className="btn primary" onClick={close}>
            Continue
          </button>
        </>
      ) : (
        <form
          className="preferences"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api('/' + path, { token, ...Object.fromEntries(new FormData(e.currentTarget)) });
              setDone(true);
              try {
                localStorage.setItem('liftoff-account', String(Date.now()));
              } catch {
                /* Other tabs will refresh on their next request. */
              }
            } catch (e) {
              setError(messageFor(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {reset && <NewPassword />}
          <button className="btn primary" disabled={busy}>
            {title}
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </Modal>
  );
}
