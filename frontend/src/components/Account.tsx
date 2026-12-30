import { useState, useEffect, useRef } from 'react';
import { GoogleSignIn } from './GoogleSignIn';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Clock3, Code2, Layers, Server, X } from 'lucide-react';
import { api, type User, type Recent } from '../lib/account';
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
            }}
          >
            {register ? 'Already registered? Sign in' : 'New to Liftoff? Create account'}
          </button>
        )}
      </form>
    </dialog>
  );
}

export function RecentProjects({ user }: { user: User }) {
  const [items, setItems] = useState<Recent[]>([]);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    let active = true;
    api<Recent[]>('/projects', undefined, user.id)
      .then((rows) => {
        if (active) setItems(rows);
      })
      .catch((e) => {
        if (active) setError(messageFor(e));
      });
    return () => {
      active = false;
    };
  }, [user.id]);
  if (error)
    return (
      <p className="inline-error" role="alert">
        {error}
      </p>
    );
  if (!items.length) return null;
  const visible = all
    ? items.filter((item) => item.title.toLowerCase().includes(query.toLowerCase()))
    : items.slice(0, 4);
  return (
    <section className="recent">
      <div className="row">
        <Clock3 size={17} />
        <h2>{all ? 'All projects' : 'Recent projects'}</h2>
        <button className="btn push" onClick={() => setAll(!all)}>
          {all ? 'Recent' : 'View all (' + items.length + ')'}
        </button>
      </div>
      {all && (
        <input
          aria-label="Search projects"
          placeholder="Search projects"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className="projects">
        {visible.map((item) => {
          const Icon = item.kind === 'node' ? Server : item.kind === 'fullstack' ? Layers : Code2;
          return (
            <Link key={item.id} title={item.title} to={'/builder/' + item.id}>
              <Icon size={21} />
              <div className="min-w-0">
                <strong className="block truncate">{item.title}</strong>
                <small>
                  {{ node: 'Node API', react: 'React', fullstack: 'Full stack', auto: 'Plan' }[item.kind]} ·{' '}
                  {new Date(item.opened).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </small>
              </div>
              <ArrowUpRight size={16} />
            </Link>
          );
        })}
      </div>
      {!visible.length && <p>No matching projects.</p>}
    </section>
  );
}
