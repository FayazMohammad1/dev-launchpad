import type { WebContainer } from '@webcontainer/api';

export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export interface Endpoint {
  method: string;
  path: string;
  description: string;
  body: string;
}
export interface ApiResponse {
  status: number;
  reason: string;
  headers: Record<string, string>;
  body: string;
  elapsed: number;
  truncated: boolean;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function pretty(value: string) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

export function readIndex(text: string) {
  const endpoints: Endpoint[] = [];
  const seen = new Set<string>();
  function visit(item: unknown, key = '') {
    if (typeof item === 'string' || key.includes(' ')) {
      const match = (/^[a-z]+\s+\//i.test(key) ? key : String(item)).match(
        /^([a-z]+)\s+(\/\S*)(?:\s+(.+))?$/i,
      );
      if (match) {
        const [, method, path, extra] = match;
        const body = extra?.startsWith('{') || extra?.startsWith('[') ? extra : '';
        item = { method, path, body, description: body ? '' : extra || item };
      }
    }
    if (Array.isArray(item)) return item.forEach((value) => visit(value));
    if (!object(item)) return;
    if (typeof item.method === 'string' && typeof item.path === 'string') {
      const method = item.method.toUpperCase();
      let path = item.path;
      if (!methods.includes(method) || !path.startsWith('/') || path.startsWith('//')) return;
      if (object(item.query)) {
        const query = new URLSearchParams();
        for (const [name, value] of Object.entries(item.query)) query.set(name, String(value));
        if (query.size) path += (path.includes('?') ? '&' : '?') + query;
      }
      const id = method + ' ' + path;
      if (seen.has(id)) return;
      seen.add(id);
      const example = item.body ?? item.exampleBody ?? item.requestBody ?? '';
      endpoints.push({
        method,
        path,
        description: typeof item.description === 'string' ? item.description : '',
        body: typeof example === 'string' ? pretty(example) : JSON.stringify(example, null, 2),
      });
      return;
    }
    for (const [name, value] of Object.entries(item)) visit(value, name);
  }
  const index: unknown = JSON.parse(text);
  if (object(index)) {
    visit(index.endpoints);
    visit(index.routes);
  } else visit(index);
  return {
    title: object(index) && typeof index.service === 'string' ? index.service : 'API explorer',
    description: object(index) && typeof index.description === 'string' ? index.description : '',
    endpoints,
  };
}

export function prepareRequest(method: string, path: string, body: string, headerText: string) {
  if (!methods.includes(method)) throw new Error('Choose an HTTP method.');
  if (!path.startsWith('/') || path.startsWith('//') || /[\\#\s]/.test(path)) {
    throw new Error('Use a local path such as /api/items?limit=10. Encode spaces as %20.');
  }
  if (/\/:[\w-]+|\{[^}]+\}/.test(path))
    throw new Error('Replace path parameters with actual values before sending.');
  let headers: unknown;
  try {
    headers = JSON.parse(headerText || '{}');
  } catch {
    throw new Error('Headers must be a JSON object.');
  }
  if (
    !object(headers) ||
    Object.entries(headers).some(
      ([name, value]) =>
        !/^[\w-]+$/.test(name) ||
        /^(host|connection|transfer-encoding|content-length|upgrade)$/i.test(name) ||
        typeof value !== 'string' ||
        /[\r\n]/.test(value),
    )
  )
    throw new Error('Use JSON headers with string values. Connection headers are managed automatically.');
  const payload = ['GET', 'HEAD'].includes(method) ? '' : body.trim();
  if (payload) {
    try {
      JSON.parse(payload);
    } catch {
      throw new Error('Invalid JSON body. Check quotes, commas and brackets.');
    }
  }
  return { method, path, body: payload, headers };
}

// Run inside the same WebContainer as the API. No CORS changes or host-side proxy.
// The request is data in argv, never interpolated into the script.
const client = `
const { port, method, path, headers, body } = JSON.parse(decodeURIComponent(process.argv[1]));
const start = Date.now();
const req = require('node:http').request({
  hostname: '127.0.0.1', port, method, path, agent: false,
  headers: { ...(body ? {'Content-Type':'application/json', 'Content-Length': Buffer.byteLength(body)} : {}), ...headers }
}, res => {
  const limit = 512 * 1024;
  const chunks = [];
  let size = 0;
  res.on('data', chunk => {
    if (size < limit) chunks.push(chunk.subarray(0, limit - size));
    size += chunk.length;
  });
  res.on('end', () => process.stdout.write(JSON.stringify({
    status: res.statusCode, reason: res.statusMessage, headers: res.headers,
    body: Buffer.concat(chunks).toString('utf8'), elapsed: Date.now()-start, truncated: size > limit
  })));
});
req.on('error', err => { console.error(err.code); process.exitCode = 1; });
req.end(body || undefined);
`;

export async function sendRequest(
  container: WebContainer,
  port: number,
  request: ReturnType<typeof prepareRequest>,
  signal: AbortSignal,
): Promise<ApiResponse> {
  signal.throwIfAborted();
  const child = await container.spawn('node', [
    '-e',
    client,
    encodeURIComponent(JSON.stringify({ port, ...request })),
  ]);
  const stop = () => child.kill();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    stop();
  }, 20000);
  signal.addEventListener('abort', stop);
  if (signal.aborted) stop();
  try {
    let output = '';
    await child.output.pipeTo(
      new WritableStream({
        write(chunk) {
          output += chunk;
        },
      }),
    );
    const code = await child.exit;
    signal.throwIfAborted();
    if (timedOut) throw new Error('No response after 20 seconds. Check the server logs before retrying.');
    if (code) throw new Error('The API did not respond. Check the server logs and retry.');
    return JSON.parse(output);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}
