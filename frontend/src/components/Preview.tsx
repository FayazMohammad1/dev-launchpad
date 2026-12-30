import {
  RefreshCw,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  Monitor,
  Tablet,
  Smartphone,
  RotateCcw,
  GripVertical,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { WebContainer } from '@webcontainer/api';
import ApiExplorer from './ApiExplorer';
import type { Status } from '../lib/runtime';

interface Props {
  onIssue: (error: string) => void;
  onThumbnail: (image: string) => void;
  saved: boolean;
  status: Status;
  output: string[];
  restart: () => void;
  run: boolean;
  start: () => void;
  generating: boolean;
  api: boolean;
  container?: WebContainer;
}

export default function Preview({
  onIssue,
  onThumbnail,
  saved,
  status,
  output,
  restart,
  run,
  start,
  generating,
  api,
  container,
}: Props) {
  const [raw, setRaw] = useState(false);
  const explorer = api && !raw;
  const [revision, setRevision] = useState(0);
  const [width, setWidth] = useState(0);
  const [full, setFull] = useState(false);
  const [path, setPath] = useState('/');
  const [address, setAddress] = useState('/');
  const [mode, setMode] = useState(() => {
    try {
      const saved = localStorage.getItem('site-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      /* Session only */
    }
    return 'system';
  });
  const [fixed, setFixed] = useState('');
  const preferred = useRef(mode);
  function remember(theme: string) {
    preferred.current = theme;
    setMode(theme);
    try {
      localStorage.setItem('site-theme', theme);
    } catch {
      /* Session only */
    }
  }
  const applying = useRef(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const { url, phase, error } = status;
  const origin = url && new URL(url).origin;
  const src = origin && origin + path;

  function sendTheme(theme: string, target: string) {
    const command = { type: 'liftoff-theme', theme };
    frame.current?.contentWindow?.postMessage(command, target);
  }

  useEffect(() => {
    function receive(e: MessageEvent) {
      if (!origin || e.origin !== origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'liftoff-error' && typeof e.data.message === 'string') onIssue(e.data.message);
      if (e.data?.type === 'liftoff-thumbnail' && typeof e.data.image === 'string') onThumbnail(e.data.image);
      if (e.data?.type === 'liftoff-ready') {
        const locked = e.data.fixed === 'dark' || e.data.fixed === 'light' ? e.data.fixed : '';
        setFixed(locked);
        if (locked) return;
        applying.current = true;
        sendTheme(preferred.current, origin);
      }
      if (e.data?.type === 'liftoff-mode' && ['system', 'light', 'dark'].includes(e.data.theme)) {
        if (applying.current && e.data.theme !== preferred.current) return;
        applying.current = false;
        remember(e.data.theme);
      }
    }
    function onFull() {
      setFull(document.fullscreenElement === wrap.current);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') setFull(false);
    }
    window.addEventListener('message', receive);
    document.addEventListener('fullscreenchange', onFull);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('message', receive);
      document.removeEventListener('fullscreenchange', onFull);
      window.removeEventListener('keydown', escape);
    };
  }, [origin, onThumbnail, onIssue]);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    if (!saved || !loaded || !origin || api) return;
    const timer = setTimeout(() => {
      if (frame.current?.offsetWidth)
        frame.current.contentWindow?.postMessage({ type: 'liftoff-capture' }, origin);
    }, 1800);
    return () => clearTimeout(timer);
  }, [loaded, saved, origin, api]);

  async function fullscreen() {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (full) return setFull(false);
    try {
      await wrap.current!.requestFullscreen();
    } catch {
      setFull(true);
    }
  }

  return (
    <div ref={wrap} className={full ? 'preview expanded' : 'preview'}>
      <div className="toolbar">
        {api && (
          <>
            <button className="btn" aria-pressed={!raw} onClick={() => setRaw(false)}>
              API explorer
            </button>
            <button className="btn" aria-pressed={raw} onClick={() => setRaw(true)}>
              Raw
            </button>
          </>
        )}
        {explorer ? (
          <button
            className="btn push"
            title="Reload API index"
            disabled={!url}
            onClick={() => setRevision((n) => n + 1)}
          >
            <RefreshCw />
          </button>
        ) : (
          <>
            <div className="row">
              {(
                [
                  [0, Monitor, 'Fit width'],
                  [768, Tablet, 'Tablet'],
                  [390, Smartphone, 'Phone'],
                ] as const
              ).map(([size, Icon, label]) => (
                <button
                  className="btn"
                  key={size}
                  title={label}
                  aria-pressed={size === width}
                  onClick={() => setWidth(size)}
                >
                  <Icon />
                </button>
              ))}
            </div>
            <form
              className="address"
              onSubmit={(e) => {
                e.preventDefault();
                const next = '/' + address.trim().replace(/^\/+/, '');
                setPath(next);
                setAddress(next);
                setRevision((n) => n + 1);
              }}
            >
              <button title="Refresh preview" disabled={!url} className="btn">
                <RefreshCw />
              </button>
              <input
                value={address}
                aria-label="Preview path"
                onChange={(e) => setAddress(e.target.value)}
                disabled={!url}
              />
            </form>
          </>
        )}
        {!api && (
          <select
            aria-label="Preview theme"
            title="Preview theme"
            disabled={!!fixed}
            value={fixed || mode}
            onChange={(e) => {
              remember(e.target.value);
              if (origin) sendTheme(e.target.value, origin);
            }}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        )}
        {src && (
          <a className="btn" title="Open in new tab" href={src} target="_blank" rel="noreferrer">
            <ExternalLink />
          </a>
        )}
        {run && (url || error) && (
          <button className="btn" title="Restart server" onClick={restart}>
            <RotateCcw />
          </button>
        )}
        <button className="btn" title={full ? 'Exit full screen' : 'Full screen'} onClick={fullscreen}>
          {full ? <Minimize /> : <Maximize />}
        </button>
      </div>
      {src && explorer && container && status.port ? (
        <ApiExplorer onIssue={onIssue} key={revision} container={container} port={status.port} />
      ) : src ? (
        <div className="stage" ref={stage}>
          <div className="device" style={{ width: width || '100%' }}>
            <iframe
              onLoad={() => setLoaded((n) => n + 1)}
              ref={frame}
              key={revision}
              src={src}
              title="Preview"
            />
            {width > 0 && (
              <button
                className="grip"
                title="Drag to resize preview"
                aria-label="Resize preview"
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const rect = stage.current!.getBoundingClientRect();
                  const x = e.clientX - rect.left + stage.current!.scrollLeft;
                  const target = x > rect.width ? x : 2 * x - rect.width;
                  setWidth(Math.max(280, Math.min(1920, Math.round(target))));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') setWidth(Math.min(1920, width + 10));
                  if (e.key === 'ArrowLeft') setWidth(Math.max(280, width - 10));
                }}
              >
                <GripVertical />
              </button>
            )}
          </div>
          {!!width && <small>{width}px</small>}
        </div>
      ) : (
        <div className="waiting">
          <img src="/liftoff.svg" alt="" width="44" />
          {error ? (
            <p role="alert">{error}</p>
          ) : generating || run ? (
            <div className="row">
              <Loader2 className="animate-spin" />
              <span className="shimmer">{generating ? 'Preparing your project…' : phase}</span>
            </div>
          ) : (
            <button className="btn outline" onClick={start}>
              Run starter
            </button>
          )}
          {(error || run) && <pre>{output.slice(-8).join('\n')}</pre>}
          {error && (
            <button className="btn outline" onClick={restart}>
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
}
