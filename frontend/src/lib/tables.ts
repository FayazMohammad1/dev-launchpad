type RecordRow = Record<string, unknown>;
const record = (value: unknown): value is RecordRow =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function tablesFor(data: unknown) {
  const entries = Array.isArray(data)
    ? [['Records', data] as const]
    : record(data)
      ? Object.entries(data)
      : [];
  return entries.flatMap(([name, value]) => {
    if (!Array.isArray(value) || !value.every(record)) return [];
    return [{ name, rows: value, columns: [...new Set(value.flatMap((row) => Object.keys(row)))] }];
  });
}
