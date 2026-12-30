import { previewEvents, capturePreview } from '../lib/diagnostics';
import { WebContainer } from '@webcontainer/api';
import { useEffect, useState } from 'react';
import { ProjectRuntime, type Status } from '../lib/runtime';

export function useWebContainer(
  files: Record<string, string>,
  run: boolean,
  onLock: (contents: string, manifest: string) => void,
) {
  const [container, setContainer] = useState<WebContainer>();
  const [runtime, setRuntime] = useState<ProjectRuntime>();
  const [status, setStatus] = useState<Status>({ phase: 'Initializing WebContainer…' });
  const [issue, setIssue] = useState('');
  const [output, setOutput] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);

  const enabled = Object.keys(files).length > 0;
  useEffect(() => {
    if (!enabled) return;
    const log = (text: string) => {
      const clean = text.replace(/\p{Cc}\[[0-9;?]*[A-Za-z]/gu, '').trimEnd();
      if (
        /internal server error|failed to resolve import|pre-transform error|error TS\d+|cannot find (?:module|package)|syntaxerror:/i.test(
          clean,
        )
      )
        setIssue(clean);
      if (clean) setOutput((prev) => [...prev, ...clean.split('\n')].slice(-250));
    };
    let cancelled = false;
    let project: ProjectRuntime | undefined;
    const timer = window.setTimeout(() => {
      if (!cancelled && !project) {
        setStatus({
          phase: 'Boot failed',
          error: 'WebContainer startup timed out. Check your connection and browser settings.',
        });
      }
    }, 60000);
    async function boot() {
      setStatus({ phase: 'Initializing WebContainer…' });
      if (!window.crossOriginIsolated)
        throw new Error('WebContainer requires cross-origin isolation (COOP/COEP).');
      const instance = await WebContainer.boot();
      if (cancelled) return instance.teardown();
      try {
        const { default: library } = await import('html2canvas/dist/html2canvas.min.js?raw');
        await instance.setPreviewScript(
          '(' + previewEvents.toString() + ')();\n' + library + '\n;(' + capturePreview.toString() + ')();',
        );
      } catch {
        log('Preview screenshots and browser diagnostics unavailable.');
      }
      if (cancelled) return instance.teardown();
      project = new ProjectRuntime(instance, setStatus, log, onLock);
      setContainer(instance);
      setRuntime(project);
      setStatus({ phase: 'Ready' });
    }
    void boot()
      .catch((error) => {
        if (cancelled) return;
        log(String(error));
        setStatus({ phase: 'Boot failed', error: String(error) });
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      cancelled = true;
      project?.dispose();
    };
  }, [enabled, onLock, attempt]);

  useEffect(() => {
    void runtime?.sync(files, run);
  }, [runtime, files, run]);

  function restart() {
    if (runtime) void runtime.sync(files, true, true);
    else setAttempt((n) => n + 1);
  }
  return { container, status, output, restart, issue, setIssue };
}
