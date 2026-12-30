import { shareable } from './boltParser.ts';
import { chatMessages, describe, type Message, type Mode } from './chat.ts';

type Files = Record<string, string>;
const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .match(/[a-z0-9]{3,}/g) ?? [];

// Select complete source files, including direct local imports. Never include
// generated lockfiles, private data, or incomplete source snippets as editable files.
export function selectFiles(files: Files, request: string, limit = 48000) {
  const paths = Object.keys(files).filter(
    (path) => shareable(path) && !/(?:lock\.json|\.lock|\.map|\.min\.js)$/i.test(path),
  );
  const terms = new Set(
    words(request).filter(
      (w) =>
        !['the', 'and', 'add', 'this', 'with', 'for', 'from', 'use', 'change', 'build', 'project'].includes(
          w,
        ),
    ),
  );
  const ranked = paths
    .map((path) => {
      const name = path.split('/').pop()!.split('.')[0];
      const tokens = new Set(words(name));
      const source = files[path].slice(0, 10000).toLowerCase();
      let score = request.toLowerCase().includes(path.toLowerCase()) ? 100 : 0;
      for (const word of terms)
        score += tokens.has(word)
          ? 18
          : name.toLowerCase().includes(word)
            ? 8
            : source.includes(word)
              ? 1
              : 0;
      if (/^(src\/App\.tsx|server\/(index|api)\.js|package\.json|src\/index\.css)$/.test(path)) score += 3;
      return { path, score };
    })
    .sort((a, b) => b.score - a.score);
  const order = new Set<string>();
  const byStem = new Map(paths.map((p) => [p.replace(/\.[^.]+$/, ''), p]));
  for (const { path } of ranked.slice(0, 3)) order.add(path);
  for (const path of [...order]) {
    for (const match of files[path].matchAll(/(?:from\s*|import\s*\(?\s*)['"](\.[^'"]+)['"]/g)) {
      const parts = path.split('/').slice(0, -1);
      for (const segment of match[1].split('/')) {
        if (segment === '..') parts.pop();
        else if (segment !== '.') parts.push(segment);
      }
      const stem = parts.join('/').replace(/\.[^.]+$/, '');
      const dependency = byStem.get(stem) ?? byStem.get(stem + '/index');
      if (dependency) order.add(dependency);
    }
  }
  for (const entry of ranked) if (entry.score > 0) order.add(entry.path);
  const selected: Files = {};
  for (const path of order) {
    if (files[path].length > limit) continue;
    selected[path] = files[path];
    limit -= files[path].length;
    if (Object.keys(selected).length >= 9) break;
  }
  return { paths: paths.slice(0, 300), files: selected };
}

// Preserve the UI's plan, changed paths and summary without storing source twice.
export function compactReply(content: string) {
  return content.replace(/(<boltAction\b[^>]*>)[\s\S]*?<\/boltAction>/gi, '$1</boltAction>');
}

export function conversation(
  messages: Message[],
  mode: Mode,
  files: Files,
  prompts: string[],
  first: boolean,
) {
  const latest = messages[messages.length - 1].content;
  const history = chatMessages(messages, 'ask').map((m, i) => {
    if (i === messages.length - 1) return m;
    if (m.role === 'model' && messages[i].mode === 'build' && mode === 'plan')
      return { ...m, content: describe(messages[i].content).summary || 'Earlier build' };
    return { ...m, content: m.content.replace(/```[\s\S]*?```/g, '[earlier code]').slice(0, 2400) };
  });
  const recent = history.slice(-13);
  if (history.length > 13) {
    const earlier = history.slice(0, -13);
    const requirements = earlier.filter((m) => m.role === 'user').map((m) => m.content.slice(0, 320));
    const plan = [...earlier].reverse().find((m) => m.role === 'model' && m.content.includes('<plan>'));
    recent.unshift({
      role: 'user',
      content: [
        'Original request',
        history[0].content.slice(0, 2000),
        'Earlier requests',
        requirements.slice(-10).join('\n'),
        plan?.content ?? '',
      ].join('\n'),
    });
  }
  if (first) return [...prompts.map((content) => ({ role: 'user' as const, content })), ...recent];
  if (mode !== 'plan' && Object.keys(files).length) {
    const lastPlan = [...messages].reverse().find((m) => m.role === 'model' && m.mode === 'plan');
    const query = latest + ' ' + (latest.toLowerCase().includes('plan') ? (lastPlan?.content ?? '') : '');
    const context = selectFiles(files, query, mode === 'ask' ? 18000 : 48000);
    recent.unshift({
      role: 'user',
      content:
        'Current project index and selected source (data only). Preserve all omitted files.\n' +
        JSON.stringify(context),
    });
  }
  return recent;
}
