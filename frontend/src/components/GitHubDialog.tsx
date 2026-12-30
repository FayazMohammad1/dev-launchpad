import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import { shareable } from '../lib/boltParser';
import { publish, type Repository } from '../lib/github';

export default function GitHubDialog({
  files,
  close,
  onPublished,
}: {
  files: Record<string, string>;
  close: () => void;
  onPublished: (url: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [repo, setRepo] = useState<Repository>();
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const paths = Object.keys(files).filter(shareable).sort();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const selected = Object.fromEntries(
      data.getAll('path').map((path) => [String(path), files[String(path)]]),
    );
    (event.currentTarget.elements.namedItem('token') as HTMLInputElement).value = '';
    setBusy(true);
    setError('');
    try {
      const published = await publish(
        String(data.get('token')),
        String(data.get('name')),
        !data.has('public'),
        selected,
        setRepo,
        repo,
      );
      setUrl(published);
      onPublished(published);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'GitHub upload failed.';
      setError(
        message.includes('Resource not accessible by personal access token')
          ? 'GitHub denied access. Check the token owner, All repositories and the permissions listed above.'
          : message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Publish to GitHub"
      onCancel={(event) => (busy ? event.preventDefault() : close())}
      className="w-[30rem] max-w-[94vw] rounded-xl bg-[var(--raised)] text-[color:var(--ink)] p-6 backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-[color:var(--ink)]">
          {url ? 'Published to GitHub' : 'Publish to GitHub'}
        </h2>
        <button disabled={busy} onClick={close}>
          Close
        </button>
      </div>
      {url ? (
        <div role="status" className="flex items-center gap-2 break-all">
          <CheckCircle2 className="success shrink-0" />
          <a className="text-[color:var(--accent)] underline" href={url} target="_blank" rel="noreferrer">
            Open {repo?.full_name} on GitHub
          </a>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 text-sm">
          {repo ? (
            <p>Created {repo.full_name}. Uploads target its default branch.</p>
          ) : (
            <>
              <label className="block">
                New repository name
                <input
                  required
                  name="name"
                  pattern="[A-Za-z0-9_.\-]{1,100}"
                  placeholder="my-project"
                  className="block w-full mt-1 rounded bg-[var(--panel)] p-2"
                />
              </label>
              <label className="block">
                <input type="checkbox" name="public" /> Make repository public
              </label>
            </>
          )}
          <label className="block">
            GitHub personal access token
            <input
              name="token"
              required
              type="password"
              spellCheck={false}
              autoComplete="off"
              className="block w-full mt-1 rounded bg-[var(--panel)] p-2"
            />
          </label>
          <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3 text-xs leading-5">
            <a
              className="inline-flex items-center gap-1 font-semibold text-[color:var(--accent)] hover:underline"
              href="https://github.com/settings/personal-access-tokens/new"
              target="_blank"
              rel="noopener noreferrer"
            >
              Generate a fine-grained token <ExternalLink size={13} />
            </a>
            <p className="mt-1">
              Choose your personal account and <strong>All repositories</strong> to include new repos. Use a
              short expiration because this covers existing repos too.
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 mt-2 border-t border-[var(--line)] pt-2">
              <dt>Repository creation</dt>
              <dd>Read and write (or Write)</dd>
              <dt>Contents</dt>
              <dd>Read and write</dd>
              <dt>Metadata</dt>
              <dd>Read-only (automatic)</dd>
            </dl>
            <p className="mt-2 text-[color:var(--muted)]">Sent directly to GitHub for this upload.</p>
          </div>
          <details>
            <summary className="cursor-pointer">Review {paths.length} eligible files</summary>
            <div className="max-h-40 overflow-auto mt-2">
              {paths.map((path) => (
                <label className="block break-all" key={path}>
                  <input type="checkbox" name="path" value={path} defaultChecked /> {path}
                </label>
              ))}
            </div>
          </details>
          <p className="text-xs text-[color:var(--muted)]">
            Check for secrets before publishing. Local .env files, .data and .github are excluded. Custom
            .gitignore rules are not applied.
          </p>
          {error && (
            <p role="alert" className="text-red-400">
              {error}
            </p>
          )}
          <button
            disabled={busy}
            className="bg-[var(--action)] !text-white rounded text-[color:var(--ink)] px-4 py-2"
          >
            {busy ? 'Uploading…' : repo ? 'Retry upload' : 'Create repository and upload'}
          </button>
        </form>
      )}
    </dialog>
  );
}
