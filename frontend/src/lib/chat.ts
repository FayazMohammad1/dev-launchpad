import { checkResponse } from './errors.ts';
export type Mode = 'build' | 'plan' | 'ask';
export type Message = { image?: string; role: 'user' | 'model'; content: string; mode?: Mode };

// Some replies escape the whole Markdown document. Keep literal escapes inside code.
export function normalizeMarkdown(text: string) {
  if (!/^\s*\\(?:#{1,6}\s|\*\s|\*\\\*)/m.test(text)) return text;
  return text
    .replace(/\\`/g, '`')
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((part, i) => (i % 2 ? part : part.replace(/\\([#*`])/g, '$1')))
    .join('');
}

export async function readChat(
  res: Response,
  update: (value: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  await checkResponse(res);
  let result = '';
  // A provider or proxy can combine many tokens into one chunk. Yield between
  // small groups of words, but never slow down the hidden source files.
  async function append(text: string) {
    const prose = !result.includes('<boltArtifact') || result.includes('</boltArtifact>');
    if (prose && text.length > 80 && !text.includes('<boltArtifact') && !documentHidden()) {
      const size = Math.max(28, Math.ceil(text.length / 18));
      while (text.length > size && !documentHidden()) {
        signal?.throwIfAborted();
        result += text.slice(0, size);
        text = text.slice(size);
        update(result);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
    signal?.throwIfAborted();
    result += text;
    update(result);
  }
  function documentHidden() {
    return typeof document === 'undefined' || document.hidden;
  }
  if (!res.headers.get('content-type')?.includes('ndjson')) {
    const json = await res.json();
    if (!(json.response || json.text)) throw new Error(json.error || 'No response received.');
    await append(json.response || json.text);
    return result;
  }
  if (!res.body) throw new Error('No response received. Try again.');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    buffer += value || '';
    const lines = buffer.split('\n');
    buffer = done ? '' : lines.pop()!;
    // Combine tiny events delivered in the same network packet so the browser
    // can paint partial replies even when several events arrive at once.
    let batch = '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event.error) throw new Error(event.error);
      if (event.done) {
        if (batch) await append(batch);
        if (!result.trim()) throw new Error('Empty reply. Please retry.');
        return result;
      }
      if (event.text) batch += event.text;
    }
    if (batch) await append(batch);
    if (done) throw new Error('Response interrupted. Please retry.');
  }
}

export function describe(text: string) {
  const intro = text.split(/<(?:plan|boltArtifact|boltAction|summary|keyFeatures)\b/i)[0].trim();
  const plan = text.match(/<plan>([\s\S]*?)(?:<\/plan>|$)/i)?.[1] || '';
  const steps = [...plan.matchAll(/<step\b([^>]*)>([\s\S]*?)<\/step>/gi)].map(([, attrs, title]) => ({
    title: title.trim(),
    path: attrs.match(/filePath=["']([^"']+)["']/)?.[1],
  }));
  const files = [...text.matchAll(/<boltAction\b([^>]*)>[\s\S]*?<\/boltAction>/gi)]
    .map((m) => m[1].match(/filePath=["']([^"']+)["']/)?.[1])
    .filter((path): path is string => !!path);
  const tail = text.includes('</boltArtifact>') ? text.split('</boltArtifact>').pop()! : '';
  const summary = (
    tail.match(/<summary>([\s\S]*?)(?:<\/summary>|$)/i)?.[1] ?? tail.split(/<(?:keyFeatures|suggestion)>/i)[0]
  )
    .replace(/<[^>]*$/, '')
    .trim();
  const features = [...tail.matchAll(/<feature>([\s\S]*?)<\/feature>/gi)].map((m) => m[1]);
  const suggestions = [...tail.matchAll(/<suggestion>([\s\S]*?)<\/suggestion>/gi)]
    .slice(0, 3)
    .map((m) => m[1].trim());
  return { intro, steps, files, summary, features, suggestions };
}

// Keep unexpected implementation output out of both streamed replies and later turns.
export function discussionText(text: string, mode?: Mode) {
  if (mode !== 'plan' && mode !== 'ask') return text;
  const prose = text.split(/<bolt(?:Artifact|Action)\b/i, 1)[0];
  if (mode === 'ask') return prose;
  return prose.split(/```|(?<=<\/plan>)/i, 1)[0];
}

export function hasOpenPlan(messages: Message[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== 'model') continue;
    if (message.mode === 'plan') return true;
    if (message.mode === 'build' && describe(message.content).files.length) return false;
  }
  return false;
}

export function chatMessages(messages: Message[], mode: Mode, prompts: string[] = []) {
  const history = messages.map(({ role, content, mode: previous }) => {
    if (role === 'user') return { role, content };
    if (previous === 'plan' || previous === 'ask')
      return { role, content: discussionText(content, previous) };
    if (mode === 'build') return { role, content };
    // Retain an overview of an existing project without replaying its source.
    const { intro, summary, features, files } = describe(content);
    return { role, content: [intro, summary, ...features, files.join(', ')].filter(Boolean).join('\n') };
  });
  if (mode !== 'build') return history;
  return [...prompts.map((content) => ({ role: 'user', content })), ...history];
}
