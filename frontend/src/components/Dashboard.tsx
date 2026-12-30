import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Grid2X2, List, Star, Pencil, Trash2, Server, Layers, Code2, Notebook } from 'lucide-react';
import { api, type Recent } from '../lib/account';
import { API_BASE } from '../lib/config';
import { messageFor } from '../lib/errors';

const kinds = { react: 'React', node: 'Node API', fullstack: 'Full stack', auto: 'Plan' };
export type Page = 'New project' | 'All projects' | 'Favorites';
export function Dashboard({ owner, page, show }: { owner: string; page: Page; show: (p: Page) => void }) {
  const [items, setItems] = useState<Recent[]>([]);
  const [list, setList] = useState(false);
  const [query, search] = useState('');
  const [kind, filter] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const recent = page === 'New project';
  useEffect(() => {
    api<Recent[]>('/projects', undefined, owner)
      .then(setItems)
      .catch((e) => setError(messageFor(e)));
  }, [owner]);
  async function manage(item: Recent, action: string) {
    const title = action === 'rename' ? prompt('Project name', item.title)?.trim() : undefined;
    if (action === 'rename' && (!title || title === item.title)) return;
    if (action === 'delete' && !confirm('Delete “' + item.title + '” and all its versions permanently?'))
      return;
    setBusy(true);
    setError('');
    try {
      await api('/projects/' + item.id + '/manage', { action, title }, owner);
      setItems(await api<Recent[]>('/projects', undefined, owner));
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }
  const visible = recent
    ? items.slice(0, 4)
    : items.filter(
        (item) =>
          (page !== 'Favorites' || item.favorite) &&
          (!kind || item.kind === kind) &&
          item.title.toLowerCase().includes(query.toLowerCase()),
      );
  if (recent && !items.length && !error) return null;
  return (
    <section className="library">
      <div className="row">
        <h2>{recent ? 'Recently opened' : page}</h2>
        {recent ? (
          <button className="btn push" onClick={() => show('All projects')}>
            View all →
          </button>
        ) : (
          <button
            className="btn push"
            title={list ? 'Grid view' : 'List view'}
            onClick={() => setList(!list)}
          >
            {list ? <Grid2X2 /> : <List />}
          </button>
        )}
      </div>
      {!recent && (
        <div className="row filters">
          <input
            type="search"
            placeholder="Search projects"
            aria-label="Search projects"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select aria-label="Filter by type" value={kind} onChange={(e) => filter(e.target.value)}>
            <option value="">All types</option>
            {Object.entries(kinds).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {!visible.length && !error && <p>No projects to show.</p>}
      <div className={'projects ' + (!recent && list ? 'list' : '')}>
        {visible.map((item) => {
          const type = item.kind as keyof typeof kinds;
          const Icon = { react: Code2, node: Server, fullstack: Layers, auto: Notebook }[type] || Code2;
          return (
            <article key={item.id}>
              <Link to={'/builder/' + item.id}>
                <div className="cover">
                  {item.hasThumbnail ? (
                    <img
                      crossOrigin="use-credentials"
                      alt=""
                      src={API_BASE + '/projects/' + item.id + '/thumbnail?' + item.modified}
                    />
                  ) : (
                    <Icon />
                  )}
                </div>
                <div className="truncate">
                  <strong>{item.title}</strong>
                  <small>
                    {kinds[type]} · Opened {new Date(item.opened).toLocaleDateString()}
                  </small>
                  <small>Modified {new Date(item.modified).toLocaleString()}</small>
                </div>
              </Link>
              <div className="row">
                {(
                  [
                    ['favorite', Star],
                    ['rename', Pencil],
                    ['duplicate', Copy],
                    ['delete', Trash2],
                  ] as const
                ).map(([action, Action]) => (
                  <button
                    key={action}
                    className="btn"
                    disabled={busy}
                    title={action === 'favorite' && item.favorite ? 'Remove favorite' : action}
                    aria-pressed={action === 'favorite' ? !!item.favorite : undefined}
                    onClick={() => manage(item, action)}
                  >
                    <Action />
                  </button>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
