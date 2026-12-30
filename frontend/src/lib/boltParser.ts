export function validPath(path: string) {
  return (
    !path.includes('\\') &&
    !/\p{Cc}/u.test(path) &&
    path
      .split('/')
      .every(
        (part) =>
          part.trim() &&
          !['.', '..', '.git', 'node_modules', '__proto__', 'constructor', 'prototype'].includes(part),
      )
  );
}

export function shareable(path: string) {
  return (
    validPath(path) &&
    !path
      .split('/')
      .some(
        (part) =>
          /^(?:\.data|\.github|\.npmrc|\.netrc|\.ssh|\.aws|dist|build|coverage|id_rsa|id_ed25519|credentials\.json|.*\.(?:pem|key|p12|pfx|log))$/i.test(
            part,
          ) ||
          (/^\.env(?:\.|$)/i.test(part) && part !== '.env.example'),
      )
  );
}

export function parseBoltArtifact(text: string): Record<string, string> {
  const files: Record<string, string> = {};

  if (!text) return files;

  const actions = text.matchAll(/<boltAction\s+([^>]+)>([\s\S]*?)<\/boltAction>/g);
  if (
    (text.match(/<boltArtifact\b/g)?.length ?? 0) !== (text.match(/<\/boltArtifact>/g)?.length ?? 0) ||
    (text.match(/<boltAction\b/g)?.length ?? 0) !== (text.match(/<\/boltAction>/g)?.length ?? 0)
  ) {
    throw new Error('Incomplete project response. Try a smaller request.');
  }
  for (const [, attrs, body] of actions) {
    if (!/\btype\s*=\s*["']file["']/.test(attrs)) continue;
    const filePath = attrs.match(/\bfilePath\s*=\s*["']([^"']+)["']/)?.[1].replace(/^\.\//, '');
    if (!filePath || !validPath(filePath)) throw new Error('Invalid project file path.');
    if (filePath === 'package-lock.json') continue;
    if (Object.prototype.hasOwnProperty.call(files, filePath))
      throw new Error('Duplicate file in response. Please retry.');
    let content = body;
    // Trim leading/trailing newlines introduced by artifact formatting
    content = content.replace(/^\n+|\n+$/g, '');

    // Many LLMs indent the entire artifact uniformly (e.g., 4 spaces).
    // Remove the common leading whitespace shared by all non-empty lines.
    content = stripUniformIndent(content);

    files[filePath] = content;
  }

  return files;
}

function stripUniformIndent(value: string): string {
  const lines = value.split('\n');
  // Collect leading whitespace for non-empty lines
  const indents: string[] = [];
  for (const line of lines) {
    if (line.trim().length === 0) continue; // ignore blank/whitespace-only lines
    const match = line.match(/^[ \t]*/);
    indents.push(match ? match[0] : '');
  }

  if (indents.length === 0) return value;

  // Find the common prefix among all indent strings
  let prefix = indents[0];
  for (let i = 1; i < indents.length && prefix.length > 0; i++) {
    const cur = indents[i];
    let j = 0;
    const max = Math.min(prefix.length, cur.length);
    while (j < max && prefix[j] === cur[j]) j++;
    prefix = prefix.slice(0, j);
  }

  if (!prefix) return value; // no common indent to remove

  // Remove exactly the common prefix from lines that have it
  const out = lines.map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : line));
  return out.join('\n');
}

export default parseBoltArtifact;
