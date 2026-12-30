import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Github, Globe, LayoutDashboard, Layers, Moon, Server, Sun, Wand2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { messageFor } from '../lib/errors';
import { GoogleSignIn } from '../components/GoogleSignIn';
import { RecentProjects } from '../components/Account';
import type { User } from '../lib/account';
import { loadTemplate } from '../lib/template';

const starters = [
  {
    name: 'Portfolio',
    icon: Globe,
    type: 'react',
    prompt:
      'Create a portfolio for a product designer with case studies, project filters and a contact section.',
  },
  {
    name: 'Dashboard',
    icon: LayoutDashboard,
    type: 'react',
    prompt:
      'Build a sales dashboard with interactive revenue charts, date filters and a searchable orders table.',
  },
  {
    name: 'REST API',
    icon: Server,
    type: 'node',
    prompt: 'Build a REST API for inventory with product search, stock updates and validation.',
  },
  {
    name: 'Booking app',
    icon: Layers,
    type: 'fullstack',
    prompt:
      'Create a studio booking app with a weekly calendar, available slots and a backend that prevents double bookings.',
  },
];

const examples = [
  'Build a project tracker for my team with deadlines and a Kanban board…',
  'Design a photography portfolio with a filterable gallery…',
  'Create an inventory REST API with stock alerts and product search…',
  'Build a full-stack booking app that prevents double bookings…',
  'Make a sales dashboard with interactive charts and date filters…',
];

export default function LandingPage({
  theme,
  onThemeToggle,
  user,
  login,
  logout,
  googleEnabled,
}: {
  user: User | null;
  login: () => void;
  logout: () => void;
  googleEnabled: boolean;
  theme: string;
  onThemeToggle: () => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [projectType, setProjectType] = useState('auto');
  const [plan, setPlan] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const navigate = useNavigate();

  const [example, setExample] = useState(0);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (prompt || focused || loading) return;
    const timer = setInterval(() => setExample((index) => (index + 1) % examples.length), 4500);
    return () => clearInterval(timer);
  }, [prompt, focused, loading]);

  async function submit() {
    if (loading || !prompt.trim()) return;
    if (!user) return login();
    setLoading(true);
    setError('');
    try {
      const starter = plan
        ? { projectType }
        : await loadTemplate(prompt, projectType, AbortSignal.timeout(60000));
      navigate('/builder/' + crypto.randomUUID(), {
        state: {
          owner: user.id,
          entry: {
            revision: 0,
            snapshot: { prompt: prompt.trim(), projectType, files: {}, history: [], ...starter },
            initialMode: plan ? 'plan' : 'build',
          },
        },
      });
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="launch">
      <div className="sky" aria-hidden="true">
        <svg viewBox="0 0 1440 450" preserveAspectRatio="none">
          {Array.from({ length: 56 }, (_, i) => (
            <path
              key={i}
              d={`M-80 ${95 + i * 6} C370 ${525 - i * 4} 970 ${70 + i * 6} 1520 ${340 - i * 5}`}
            />
          ))}
        </svg>
      </div>
      <header className="bar">
        <strong className="brand">
          <img src="/liftoff.svg" alt="" />
          Liftoff
        </strong>
        <div className="row">
          <a
            href="https://github.com/FayazMohammad1/dev-launchpad"
            target="_blank"
            rel="noreferrer"
            className="btn"
          >
            <Github />
            <span className="repo-label">GitHub</span>
          </a>
          <button
            className="btn"
            onClick={onThemeToggle}
            title={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </button>
          {user ? (
            <>
              <span className="identity truncate" title={user.email}>
                {user.email}
              </span>
              {googleEnabled && !user.googleLinked && <GoogleSignIn link expected={user.id} />}
              <button className="btn outline" onClick={logout}>
                Sign out
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={login}>
              Sign in
            </button>
          )}
        </div>
      </header>
      <main>
        <h1>
          What will you <em>build?</em>
        </h1>
        <p>Describe your idea. Watch it become a working app.</p>
        <div className="composer">
          <textarea
            ref={input}
            aria-label="Project description"
            aria-describedby={error ? 'prompt-error' : undefined}
            value={prompt}
            disabled={loading}
            onChange={(e) => {
              setPrompt(e.target.value);
              setError('');
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={examples[example]}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <div className="row">
            <div className="choice">
              <Wand2 />
              <select
                aria-label="Project type"
                value={projectType}
                disabled={loading}
                onChange={(e) => setProjectType(e.target.value)}
              >
                <option value="auto">Auto detect</option>
                <option value="react">React frontend</option>
                <option value="node">Node API</option>
                <option value="fullstack">Full stack</option>
              </select>
            </div>
            <button
              className="btn push"
              aria-pressed={plan}
              disabled={loading}
              onClick={() => setPlan(!plan)}
              title="Plan first, without writing code"
            >
              Plan
            </button>
            <button className="btn primary" disabled={loading || !prompt.trim()} onClick={submit}>
              {loading ? 'Preparing…' : plan ? 'Plan project' : 'Build'}
              <ArrowUp />
            </button>
          </div>
        </div>
        {error && (
          <p id="prompt-error" className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="ideas">
          {starters.map(({ name, icon: Icon, type, prompt }) => (
            <button
              className="btn"
              key={name}
              disabled={loading}
              onClick={() => {
                setError('');
                setPrompt(prompt);
                setProjectType(type);
                input.current?.focus();
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
        {user && <RecentProjects key={user.id} user={user} />}
      </main>
    </div>
  );
}
