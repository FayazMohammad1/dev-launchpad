import { useState, useEffect, useRef } from 'react';
import { GoogleSignIn } from './GoogleSignIn';

import { X } from 'lucide-react';
import { api, type User } from '../lib/account';
import { messageFor } from '../lib/errors';

export function Login({
  done,
  close,
  email,
  googleEnabled,
  expected,
}: {
  email?: string;
  googleEnabled: boolean;
  expected?: string;
  done: (user: User) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const label = register ? 'Create account' : 'Sign in';
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { user } = await api<{ user: User }>(register ? '/register' : '/login', data);
      done(user);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="login"
      aria-labelledby="login-title"
      onCancel={(e) => (busy ? e.preventDefault() : close())}
    >
      <div className="row">
        <img width={34} src="/liftoff.svg" alt="Liftoff" />
        <button className="btn push" disabled={busy} aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <h2 id="login-title">{label}</h2>
      <p>
        {email
          ? 'Your session expired. Sign in again, then retry the action.'
          : 'Save your code and conversations, then pick up where you left off.'}
      </p>
      {googleEnabled && (
        <>
          <GoogleSignIn expected={expected} disabled={busy} />
          <div className="email-divider">or use email</div>
        </>
      )}
      <form onSubmit={submit}>
        <label>
          Email
          <input
            type="email"
            name="email"
            defaultValue={email}
            readOnly={!!email}
            autoComplete="email"
            required
            maxLength={254}
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            minLength={12}
            maxLength={256}
            placeholder="At least 12 characters"
            autoComplete={register ? 'new-password' : 'current-password'}
          />
        </label>
        {!register && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={async (e) => {
              const input = e.currentTarget.form!.elements.namedItem('email') as HTMLInputElement;
              if (!input.reportValidity()) return;
              setNotice('');
              setError('');
              setBusy(true);
              try {
                const result = await api<{ local: boolean }>('/forgot', { email: input.value });
                setNotice(
                  'If this email has a password, check ' +
                    (result.local ? 'backend/.data/mail' : 'your inbox') +
                    ' for a reset link.',
                );
              } catch (e) {
                setError(messageFor(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Forgot password?
          </button>
        )}
        {notice && <p role="status">{notice}</p>}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Please wait…' : label}
        </button>
        {!email && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              setRegister(!register);
              setError('');
              setNotice('');
            }}
          >
            {register ? 'Already registered? Sign in' : 'New to Liftoff? Create account'}
          </button>
        )}
      </form>
    </dialog>
  );
}
