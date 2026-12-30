import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Plus, Send } from 'lucide-react';
import type { WebContainer } from '@webcontainer/api';
import {
  methods,
  prepareRequest,
  pretty,
  readIndex,
  sendRequest,
  type ApiResponse,
  type Endpoint,
} from '../lib/apiExplorer';

const root = { method: 'GET', path: '/', body: '', description: 'Service index' };

export default function ApiExplorer({
  onIssue,
  container,
  port,
}: {
  onIssue: (issue: string) => void;
  container: WebContainer;
  port: number;
}) {
  const [index, setIndex] = useState<ReturnType<typeof readIndex>>();
  const [error, setError] = useState('');
  const [selected, select] = useState<Endpoint>();
  const [search, setSearch] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await sendRequest(
          container,
          port,
          prepareRequest('GET', '/', '', ''),
          controller.signal,
        );
        if (response.status !== 200 || response.truncated) throw new Error();
        const docs = readIndex(response.body);
        setIndex(docs);
        if (!docs.endpoints.length)
          setError('No routes listed at GET /. Use New request to try a path manually.');
      } catch {
        if (!controller.signal.aborted)
          setError('Could not read the API index at GET /. Try a custom request or switch to Raw.');
      }
    }
    void load();
    return () => controller.abort();
  }, [container, port]);

  if (selected)
    return (
      <RequestForm
        onIssue={onIssue}
        endpoint={selected}
        back={() => select(undefined)}
        container={container}
        port={port}
      />
    );
  const filtered = index?.endpoints.filter((item) =>
    [item.method, item.path, item.description].join(' ').toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="sheet api">
      <div className="row flex-wrap">
        <h2>{index?.title || 'API explorer'}</h2>
        <button className="btn primary push" onClick={() => select(root)}>
          <Plus />
          New request
        </button>
      </div>
      {index?.description && <p>{index.description}</p>}
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {!index && !error && <p className="shimmer">Reading routes…</p>}
      {!!index?.endpoints.length && (
        <>
          <div className="row flex-wrap">
            <input
              aria-label="Search endpoints"
              placeholder="Search endpoints…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="push">
              {filtered?.length} of {index.endpoints.length} endpoints
            </span>
          </div>
          <div className="routes">
            {filtered?.map((item) => (
              <button key={item.method + item.path} className="route" onClick={() => select(item)}>
                <b data-method={item.method}>{item.method}</b>
                <code>{item.path}</code>
                <span>{item.description}</span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!filtered?.length && <p>No matching endpoints.</p>}
          </div>
        </>
      )}
    </section>
  );
}

function RequestForm({
  onIssue,
  endpoint,
  container,
  port,
  back,
}: {
  onIssue: (issue: string) => void;
  endpoint: Endpoint;
  container: WebContainer;
  port: number;
  back: () => void;
}) {
  const [method, setMethod] = useState(endpoint.method);
  const [path, setPath] = useState(endpoint.path);
  const [body, setBody] = useState(endpoint.body);
  const [headers, setHeaders] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ApiResponse>();
  const current = useRef<AbortController>();
  useEffect(() => () => current.current?.abort(), []);
  async function send() {
    if (busy) return;
    setError('');
    setResult(undefined);
    try {
      const request = prepareRequest(method, path.trim(), body, headers);
      setBusy(true);
      current.current = new AbortController();
      const response = await sendRequest(container, port, request, current.current.signal);
      setResult(response);
      if (response.status >= 500)
        onIssue(method + ' ' + path.split('?')[0] + ' returned HTTP ' + response.status);
    } catch (err) {
      setError(
        err instanceof Error && !(err instanceof SyntaxError)
          ? err.message
          : 'Could not read the API response. Check the server logs and retry.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="sheet api">
      <button className="btn" onClick={back}>
        <ArrowLeft />
        All endpoints
      </button>
      <h2>{endpoint.description || 'Try a request'}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <fieldset
          disabled={busy}
          onChange={() => {
            setError('');
            setResult(undefined);
          }}
        >
          <div className="row flex-wrap">
            <select aria-label="Request method" value={method} onChange={(e) => setMethod(e.target.value)}>
              {methods.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <input
              aria-label="Path and query"
              className="flex-1 min-w-32"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="/api/items?limit=10"
            />
            <button className="btn primary">
              <Send />
              {busy ? 'Sending…' : 'Send request'}
            </button>
          </div>
          {!['GET', 'HEAD'].includes(method) && (
            <label>
              Request body · JSON
              <textarea
                spellCheck={false}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="{}"
              />
            </label>
          )}
          <details>
            <summary>Request headers · JSON</summary>
            <textarea
              aria-label="Request headers"
              spellCheck={false}
              value={headers}
              onChange={(e) => setHeaders(e.target.value)}
              placeholder='{"Accept":"application/json"}'
            />
          </details>
          {!['GET', 'HEAD', 'OPTIONS'].includes(method) && (
            <p>Sending this request may change data in the running project.</p>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
      </form>
      {result && (
        <div className="response">
          <div className="row" role="status">
            <strong>Response</strong>
            <b className={result.status < 400 ? 'success' : 'text-red-400'}>
              {result.status} {result.reason}
            </b>
            <span className="push">{result.elapsed} ms</span>
          </div>
          <pre>{pretty(result.body) || 'No response body'}</pre>
          {result.truncated && <p>Showing the first 512 KB.</p>}
          <details>
            <summary>Response headers</summary>
            <pre>{JSON.stringify(result.headers, null, 2)}</pre>
          </details>
        </div>
      )}
    </section>
  );
}
