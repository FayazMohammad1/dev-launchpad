export function messageFor(error: unknown) {
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) {
    return 'Cannot reach Liftoff. Check your connection and make sure the backend is running.';
  }
  if (error instanceof SyntaxError) return 'The server returned an unreadable response. Please retry.';
  if (error instanceof Error && error.name === 'TimeoutError') return 'The request timed out. Please retry.';
  return error instanceof Error ? error.message : 'Something went wrong. Please retry.';
}

export async function checkResponse(res: Response) {
  if (res.ok) return;
  if (res.status === 401 && typeof window !== 'undefined' && !res.url.endsWith('/login')) {
    window.dispatchEvent(new Event('liftoff-session-expired'));
  }
  const body = await res.json().catch(() => null);
  if (typeof body?.error === 'string') throw new Error(body.error);
  if (res.status === 413) throw new Error('This conversation is too large. Try a smaller request.');
  if (res.status === 429) throw new Error('Too many requests. Wait a minute and try again.');
  throw new Error(`Liftoff could not complete the request (HTTP ${res.status}). Please retry.`);
}
