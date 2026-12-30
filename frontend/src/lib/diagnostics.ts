export function diagnostic(text: string) {
  return text
    .replace(
      /(authorization|password|token|secret|api[_-]?key|cookie)["']?\s*[:=]\s*[^\n]+/gi,
      '$1=[redacted]',
    )
    .replace(/\b(?:Bearer\s+|github_pat_|gh[pousr]_|AIza)[\w.~-]+/gi, '[redacted]')
    .replace(/https?:\/\/[^/\s]+/g, '')
    .replace(/\?[^\s]+/g, '')
    .slice(-2500);
}

// Runs in the WebContainer preview only. No instrumentation in exported code.
export function previewEvents() {
  const report = (message: string) =>
    parent.postMessage({ type: 'liftoff-error', message: message.slice(0, 3000) }, '*');
  window.addEventListener('error', (e) => {
    if (e.message) report(e.message + ' ' + e.filename + ':' + e.lineno + ' ' + (e.error?.stack ?? ''));
  });
  window.addEventListener('unhandledrejection', (e) => report(String(e.reason?.stack ?? e.reason)));
  const request = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const input = args[0];
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    try {
      const result = await request(...args);
      if (url.origin === location.origin && url.pathname.startsWith('/api/') && !result.ok)
        report('API ' + url.pathname + ' returned HTTP ' + result.status);
      return result;
    } catch (error) {
      if (url.origin === location.origin && (error as Error).name !== 'AbortError')
        report('Network error for ' + url.pathname);
      throw error;
    }
  };
}

export function capturePreview() {
  let busy = false;
  window.addEventListener('message', async (event) => {
    if (event.source !== parent || event.data?.type !== 'liftoff-capture' || busy) return;
    busy = true;
    try {
      const canvas = await (
        window as unknown as { html2canvas: (el: HTMLElement, opts: object) => Promise<HTMLCanvasElement> }
      ).html2canvas(document.body, {
        width: innerWidth,
        height: Math.min(innerHeight, innerWidth * 0.6),
        scale: Math.min(1, 480 / innerWidth),
        logging: false,
        imageTimeout: 3500,
        ignoreElements: (el: Element) => ['INPUT', 'TEXTAREA', 'IFRAME', 'VIDEO'].includes(el.tagName),
      });
      parent.postMessage(
        { type: 'liftoff-thumbnail', image: canvas.toDataURL('image/jpeg', 0.7) },
        event.origin,
      );
    } catch {
      /* The dashboard can still show a project icon. */
    } finally {
      busy = false;
    }
  });
}
