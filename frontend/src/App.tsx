import { AccountAction } from './components/Profile';
import LandingPage from './pages/LandingPage';
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation, Link } from 'react-router-dom';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Login } from './components/Account';
import { api, type User, type Entry } from './lib/account';
import { messageFor } from './lib/errors';

const Workspace = lazy(() => import('./pages/Workspace'));
type Appearance = { theme: 'dark' | 'light'; onThemeToggle: () => void };
function ProjectPage({ user, id, ...appearance }: Appearance & { id: string; user: User }) {
  const { state } = useLocation();
  const [entry, setEntry] = useState<Entry | null>(() => (state?.owner === user.id ? state.entry : null));
  const [error, setError] = useState('');
  useEffect(() => {
    if (entry) return;
    let active = true;
    api<Entry>('/projects/' + id, undefined, user.id)
      .then((result) => {
        if (active) setEntry(result);
      })
      .catch((e) => {
        if (active) setError(messageFor(e));
      });
    return () => {
      active = false;
    };
  }, [entry, id, user.id]);
  if (!entry)
    return (
      <div className="studio waiting">
        {error || 'Opening workspace…'}
        <Link className="btn" to="/">
          Back to Liftoff
        </Link>
      </div>
    );
  return <Workspace {...appearance} entry={entry} id={id} owner={user.id} />;
}
function Builder({ user, login, ...appearance }: Appearance & { user: User | null; login: () => void }) {
  const { id } = useParams();
  if (!user)
    return (
      <div className="studio waiting">
        Sign in to open this project.
        <button className="btn primary" onClick={login}>
          Sign in
        </button>
        <Link to="/">Back to Liftoff</Link>
      </div>
    );
  return <ProjectPage key={user.id + id} user={user} id={id!} {...appearance} />;
}

function App() {
  const [action] = useState(() =>
    /^#(verify|reset)=[a-f0-9]{64}$/.test(location.hash) ? location.hash : '',
  );
  useEffect(() => {
    if (action) history.replaceState(history.state, '', location.pathname);
  }, [action]);

  const [user, setUser] = useState<User | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState(false);
  const [error, setError] = useState('');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('dev-launchpad-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('dev-launchpad-theme', theme);
    } catch {
      /* Session only */
    }
  }, [theme]);
  useEffect(() => {
    const refresh = () =>
      api<{ user: User | null; googleEnabled: boolean }>('/session')
        .then((data) => {
          setUser(data.user);
          setGoogleEnabled(data.googleEnabled);
          if (data.user) setDialog(false);
          setError('');
        })
        .catch((e) => setError(messageFor(e)))
        .finally(() => setLoading(false));
    void refresh();
    const sync = (e: StorageEvent) => {
      if (e.key === 'liftoff-account') void refresh();
    };
    const channel = new BroadcastChannel('liftoff-google');
    channel.onmessage = (event) => {
      if (event.data === 'success' || event.data === 'linked') void refresh();
    };
    const reauthenticate = () => setDialog(true);
    window.addEventListener('liftoff-session-expired', reauthenticate);
    window.addEventListener('storage', sync);
    return () => {
      channel.close();
      window.removeEventListener('storage', sync);
      window.removeEventListener('liftoff-session-expired', reauthenticate);
    };
  }, []);
  function update(next: User | null) {
    setUser(next);
    setDialog(false);
    setError('');
    try {
      localStorage.setItem('liftoff-account', String(Date.now()));
    } catch {
      /* Session only */
    }
  }
  async function logout() {
    try {
      await api('/logout', {});
      update(null);
    } catch (e) {
      setError(messageFor(e));
    }
  }
  const appearance = { theme, onThemeToggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
  const auth = { user, login: () => setDialog(true) };
  return (
    <div className={theme === 'light' ? 'theme-light' : undefined}>
      {error && (
        <div role="alert" className="inline-error">
          {error}
        </div>
      )}
      {action && <AccountAction action={action} close={() => location.replace('/')} />}
      {dialog && (
        <Login
          googleEnabled={googleEnabled}
          expected={user?.id}
          email={user?.email}
          close={() => setDialog(false)}
          done={update}
        />
      )}
      <BrowserRouter>
        <Suspense fallback={<div className="studio waiting">Opening workspace…</div>}>
          {loading ? (
            <div className="studio waiting">Opening Liftoff…</div>
          ) : (
            <Routes>
              <Route
                path="/"
                element={
                  <LandingPage
                    update={update}
                    googleEnabled={googleEnabled}
                    {...appearance}
                    {...auth}
                    logout={logout}
                  />
                }
              />
              <Route path="/builder/:id" element={<Builder {...appearance} {...auth} />} />
              <Route path="*" element={<Navigate replace to="/" />} />
            </Routes>
          )}
        </Suspense>
      </BrowserRouter>
    </div>
  );
}
export default App;
