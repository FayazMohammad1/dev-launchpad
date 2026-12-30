import { useEffect, useRef, useState } from 'react';
import { diffLines } from 'diff';
import { Bookmark, Undo2, X } from 'lucide-react';
import { api, type Project } from '../lib/account';
import { messageFor } from '../lib/errors';

type Files = Project['files'];
type Version = { revision: number; label: string; created: number; bookmarked: number };
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog className="work-dialog" aria-label={title} ref={ref} onCancel={close}>
      <header className="row">
        <h2>{title}</h2>
        <button className="btn push" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function Changes({ before, after }: { before: Files; after: Files }) {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (p) => before[p] !== after[p] && p !== 'package-lock.json',
  );
  const [path, setPath] = useState('');
  const file = paths.includes(path) ? path : paths[0];
  if (!file) return <p>No source changes.</p>;
  const old = before[file] ?? '',
    next = after[file] ?? '';
  const parts = diffLines(old, next, { timeout: 150 }) ?? [
    { removed: true, value: old },
    { added: true, value: next },
  ];
  return (
    <div className="changes">
      <label>
        {paths.length} changed {paths.length === 1 ? 'file' : 'files'}{' '}
        <select aria-label="Changed file" value={file} onChange={(e) => setPath(e.target.value)}>
          {paths.map((p) => (
            <option key={p} value={p}>
              {!(p in before) ? '+ ' : !(p in after) ? '− ' : ''}
              {p}
            </option>
          ))}
        </select>
      </label>
      <pre>
        {parts.map((part, i) => (
          <span key={i} className={part.added ? 'plus' : part.removed ? 'minus' : ''}>
            {part.value.replace(/^./gm, (c) => (part.added ? '+ ' : part.removed ? '− ' : '  ') + c)}
          </span>
        ))}
      </pre>
    </div>
  );
}

export function Versions({
  id,
  owner,
  files,
  restore,
  close,
}: {
  id: string;
  owner: string;
  files: Files;
  restore: (project: Project, revision: number) => void;
  close: () => void;
}) {
  const [list, setList] = useState<Version[]>([]);
  const [selected, select] = useState(0);
  const [base, compare] = useState(0);
  const [snapshots, setSnapshots] = useState<Record<number, Project>>({});
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const root = '/projects/' + id + '/versions';
  useEffect(() => {
    api<Version[]>(root, undefined, owner)
      .then((rows) => {
        setList(rows);
        select(rows[1]?.revision ?? rows[0]?.revision ?? 0);
        setLoaded(true);
      })
      .catch((e) => setError(messageFor(e)));
  }, [root, owner]);
  useEffect(() => {
    let active = true;
    for (const rev of new Set([selected, base]))
      if (rev && !snapshots[rev])
        api<Project>(root + '/' + rev, undefined, owner)
          .then((data) => {
            if (active) setSnapshots((prev) => ({ ...prev, [rev]: data }));
          })
          .catch((e) => setError(messageFor(e)));
    return () => {
      active = false;
    };
  }, [root, owner, base, selected, snapshots]);
  async function bookmark(rev: number) {
    try {
      await api(root + '/' + rev + '/bookmark', {}, owner);
      setList((rows) =>
        rows.map((row) => (row.revision === rev ? { ...row, bookmarked: 1 - row.bookmarked } : row)),
      );
    } catch (e) {
      setError(messageFor(e));
    }
  }
  const target = snapshots[selected];
  const source = base ? snapshots[base]?.files : files;
  const undo = list[1]?.revision === selected && !base;
  return (
    <Modal title="Version history" close={close}>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {!loaded ? (
        'Loading versions…'
      ) : !list.length ? (
        'Your next build will create a checkpoint.'
      ) : (
        <>
          <div className="versions">
            {list.map((v, i) => (
              <div className="row" key={v.revision}>
                <button
                  className="btn"
                  title={v.bookmarked ? 'Remove bookmark' : 'Bookmark'}
                  aria-pressed={!!v.bookmarked}
                  onClick={() => bookmark(v.revision)}
                >
                  <Bookmark />
                </button>
                <button
                  className="btn"
                  aria-pressed={v.revision === selected}
                  onClick={() => select(v.revision)}
                >
                  V{list.length - i}
                  <span className="truncate">{v.label}</span>
                  <small>{new Date(v.created).toLocaleString()}</small>
                </button>
              </div>
            ))}
          </div>
          <label>
            Compare against{' '}
            <select value={base} onChange={(e) => compare(Number(e.target.value))}>
              <option value="0">Current code</option>
              {list.map((v, i) => (
                <option key={v.revision} value={v.revision}>
                  V{list.length - i}
                </option>
              ))}
            </select>
          </label>
          {source && target ? <Changes before={source} after={target.files} /> : <p>Loading files…</p>}
          <button
            className="btn primary"
            disabled={!target}
            onClick={() => {
              if (
                window.confirm(
                  'Restore the selected code and conversation? The current code stays in version history.',
                )
              )
                restore(target, selected);
            }}
          >
            <Undo2 />
            {undo ? 'Undo last change' : 'Restore version'}
          </button>
        </>
      )}
    </Modal>
  );
}
