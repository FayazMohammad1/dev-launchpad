// Gemini produces a bounded list of strings. Only the server creates UI markup.
export const planConfig = {
  responseMimeType: 'application/json',
  responseJsonSchema: {
    type: 'array',
    items: { type: 'string' },
    minItems: 3,
    maxItems: 6,
  },
  maxOutputTokens: 768,
  stopSequences: ['<boltArtifact', '<boltAction'],
};

export class InvalidPlan extends Error {}

function formatItem(value: unknown, index: number) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 300 ||
    /[<>\r\n`{}]|^\s*(?:import|export|const|function)\s/.test(value)
  ) {
    throw new InvalidPlan();
  }
  return index === 0 ? value.trim() + '\n\n<plan>' : '<step>' + value.trim() + '</step>';
}

export function formatPlan(raw: string) {
  let items: unknown;
  try {
    // Some responses wrap even schema-constrained JSON in a Markdown fence.
    const fenced = raw.trim().match(/^```(?:json)?\s*(\[[\s\S]*\])\s*```$/i);
    items = JSON.parse(fenced?.[1] ?? raw);
  } catch {
    throw new InvalidPlan();
  }
  if (!Array.isArray(items) || items.length < 3 || items.length > 6) throw new InvalidPlan();
  return items.map(formatItem).join('') + '</plan>';
}

// Emit complete JSON strings only. A chunk can end inside an escaped quote.
// Validate the entire array before closing the plan and committing the turn.
export class PlanStream {
  private raw = '';
  private emitted = '';

  append(chunk: string) {
    this.raw += chunk;
    // The opening fence may arrive one character at a time.
    const start = this.raw.trimStart();
    if (!start || '```json'.startsWith(start.trimEnd().toLowerCase())) return '';
    if (!/^(?:```(?:json)?\s*)?\[/i.test(start)) throw new InvalidPlan();
    const items = Array.from(this.raw.matchAll(/"(?:[^"\\]|\\.)*"/g), (match) => JSON.parse(match[0]));
    if (items.length > 6) throw new InvalidPlan();
    const next = items.map(formatItem).join('');
    const delta = next.slice(this.emitted.length);
    this.emitted = next;
    return delta;
  }

  finish() {
    return formatPlan(this.raw).slice(this.emitted.length);
  }
}
