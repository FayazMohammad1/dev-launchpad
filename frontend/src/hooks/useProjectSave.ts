import { useEffect, useRef, useState } from 'react';
import { api, type Project } from '../lib/account';
import { messageFor } from '../lib/errors';

export function useProjectSave(id: string, owner: string, initialRevision: number, project: Project) {
  const revision = useRef(initialRevision);
  const previous = useRef('');
  const queue = useRef(Promise.resolve());
  const [status, setStatus] = useState(initialRevision ? 'Saved' : '');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(0);
  useEffect(() => {
    if (!project.history.length) return;
    const serialized = JSON.stringify(project);
    if (previous.current === serialized) return;
    const first = !previous.current;
    previous.current = serialized;
    if (first && initialRevision && !attempt) return;
    pending.current++;
    setStatus('Saving…');
    setError('');
    queue.current = queue.current.then(async () => {
      try {
        const result = await api<{ revision: number }>(
          '/projects/' + id,
          { revision: revision.current, snapshot: project },
          owner,
        );
        revision.current = result.revision;
        if (pending.current === 1) {
          setStatus('Saved');
          setError('');
        }
      } catch (e) {
        if (pending.current === 1) {
          setStatus('Save failed');
          setError(messageFor(e));
        }
      } finally {
        pending.current--;
      }
    });
  }, [id, owner, project, initialRevision, attempt]);
  return {
    status,
    error,
    retry: () => {
      previous.current = '';
      setAttempt((n) => n + 1);
    },
  };
}
