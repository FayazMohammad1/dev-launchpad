import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Table2, Database as Cylinder } from 'lucide-react';
import type { WebContainer } from '@webcontainer/api';
import { tablesFor } from '../lib/tables';

const store = '.data/store.json';
export default function Database({
  container,
  files,
  openPreview,
}: {
  container?: WebContainer;
  files: Record<string, string>;
  openPreview: () => void;
}) {
  const [revision, refresh] = useState(0);
  const [source, setSource] = useState(store);
  const [value, setValue] = useState<unknown>();
  const [selected, select] = useState('');
  const [raw, setRaw] = useState(false);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const sources = Object.keys(files).filter(
    (path) =>
      path !== store && path.endsWith('.json') && !/(^|\/)(package(-lock)?|tsconfig.*)\.json$/.test(path),
  );
  const content = files[source];
  useEffect(() => {
    let active = true;
    setError('');
    setValue(undefined);
    async function load() {
      const text = source === store && container ? await container.fs.readFile(store, 'utf-8') : content;
      if (active && text !== undefined) setValue(JSON.parse(text));
    }
    if (container || source !== store)
      void load().catch((err) => {
        if (active)
          setError(
            err instanceof SyntaxError
              ? 'This file contains invalid JSON.'
              : 'No local store yet. Start a project that writes to .data/store.json or select a project JSON file.',
          );
      });
    return () => {
      active = false;
    };
  }, [container, revision, source, content]);
  const tables = useMemo(() => tablesFor(value), [value]);
  const table = tables.find((item) => item.name === selected);
  const rows = useMemo(
    () =>
      table?.rows.filter(
        (row) => !filter || JSON.stringify(row).toLowerCase().includes(filter.toLowerCase()),
      ) || [],
    [table, filter],
  );
  const json = raw || !tables.length;
  return (
    <div className="h-full flex flex-col">
      <div className="toolbar">
        <button
          className="btn"
          disabled={!tables.length}
          aria-pressed={!json}
          onClick={() => {
            setRaw(false);
            select('');
          }}
        >
          Tables
        </button>
        <button className="btn" aria-pressed={json} onClick={() => setRaw(true)}>
          JSON
        </button>
        <select
          className="push"
          aria-label="Data source"
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            select('');
            setRaw(false);
          }}
        >
          {[store, ...sources].map((path) => (
            <option key={path}>{path}</option>
          ))}
        </select>
        <button
          className="btn"
          title="Refresh data"
          onClick={() => {
            refresh((n) => n + 1);
            setPage(0);
          }}
        >
          <RefreshCw />
        </button>
      </div>
      {error || value === undefined ? (
        <div className="waiting">
          <Cylinder />
          <p>{error || 'Waiting for the workspace…'}</p>
          <button className="btn outline" onClick={openPreview}>
            Open preview
          </button>
        </div>
      ) : (
        <section className="sheet">
          {json ? (
            <>
              <h2>JSON data</h2>
              <pre>{JSON.stringify(value, null, 2)}</pre>
            </>
          ) : !table ? (
            <>
              <h2>Tables</h2>
              <p>Read-only snapshot · {source === store ? 'Current session' : 'Project file'}</p>
              <div className="tablegrid">
                {tables.map(({ name, rows }) => (
                  <button
                    key={name}
                    className="btn outline"
                    onClick={() => {
                      select(name);
                      setFilter('');
                      setPage(0);
                    }}
                  >
                    <Table2 />
                    <strong className="truncate">{name}</strong>
                    <span className="push">
                      {rows.length} {rows.length === 1 ? 'row' : 'rows'}
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <button className="btn" onClick={() => select('')}>
                <ChevronLeft />
                All tables
              </button>
              <h2>{table.name}</h2>
              <div className="row flex-wrap">
                <input
                  placeholder="Filter records…"
                  aria-label="Filter records"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setPage(0);
                  }}
                />
                <span className="push">
                  {rows.length ? page * 25 + 1 : 0}–{Math.min(rows.length, (page + 1) * 25)} of {rows.length}
                </span>
                <button
                  className="btn"
                  disabled={!page}
                  title="Previous page"
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  className="btn"
                  disabled={(page + 1) * 25 >= rows.length}
                  title="Next page"
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
              {rows.length ? (
                <div className="records">
                  <table>
                    <thead>
                      <tr>
                        {table.columns.map((key) => (
                          <th key={key}>{key}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(page * 25, page * 25 + 25).map((row, i) => (
                        <tr key={i}>
                          {table.columns.map((key) => (
                            <td key={key}>
                              {typeof row[key] === 'string' ? row[key] : (JSON.stringify(row[key]) ?? '—')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>{filter ? 'No matching records.' : 'This table is empty.'}</p>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
