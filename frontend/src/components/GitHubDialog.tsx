import { useEffect, useRef, useState } from 'react';
import { shareable } from '../lib/boltParser';
import { publish, type Repository } from '../lib/github';

export default function GitHubDialog({ files, close }: {
  files: Record<string, string>; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [repo, setRepo] = useState<Repository>();
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const paths = Object.keys(files).filter(shareable).sort();
  useEffect(() => { dialog.current?.showModal(); }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const selected = Object.fromEntries(data.getAll('path').map(path => [String(path), files[String(path)]]));
    (event.currentTarget.elements.namedItem('token') as HTMLInputElement).value = '';
    setBusy(true);
    setError('');
    try {
      setUrl(await publish(String(data.get('token')), String(data.get('name')),
        !data.has('public'), selected, setRepo, repo));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub upload failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-label="Publish to GitHub" onCancel={event => busy ? event.preventDefault() : close()}
      className="w-[30rem] max-w-[94vw] rounded-xl bg-[#161b22] text-gray-300 p-6 backdrop:bg-black/70">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-white">Publish to GitHub</h2>
        <button disabled={busy} onClick={close}>Close</button>
      </div>
      {url ? <a className="text-blue-400 underline" href={url} target="_blank" rel="noreferrer">Open {repo?.full_name} on GitHub</a> :
        <form onSubmit={submit} className="space-y-4 text-sm">
          {repo ? <p>Created {repo.full_name}. Uploads target its default branch.</p> : <>
            <label className="block">New repository name
              <input required name="name" pattern="[A-Za-z0-9_.\-]{1,100}" placeholder="my-project"
                className="block w-full mt-1 rounded bg-[#0d1117] p-2" />
            </label>
            <label className="block"><input type="checkbox" name="public" /> Make repository public</label>
          </>}
          <label className="block">GitHub personal access token
            <input name="token" required type="password" spellCheck={false} autoComplete="off" className="block w-full mt-1 rounded bg-[#0d1117] p-2" />
          </label>
          <p className="text-xs text-gray-400">Use a short-lived token with repository creation and contents write permissions. Sent directly to GitHub for this upload.</p>
          <details>
            <summary className="cursor-pointer">Review {paths.length} eligible files</summary>
            <div className="max-h-40 overflow-auto mt-2">
              {paths.map(path => <label className="block break-all" key={path}>
                <input type="checkbox" name="path" value={path} defaultChecked /> {path}
              </label>)}
            </div>
          </details>
          <p className="text-xs text-gray-400">Check for secrets before publishing. Local .env files, .data and .github are excluded. Custom .gitignore rules are not applied.</p>
          {error && <p role="alert" className="text-red-400">{error}</p>}
          <button disabled={busy} className="bg-blue-600 rounded text-white px-4 py-2">
            {busy ? 'Uploading…' : repo ? 'Retry upload' : 'Create repository and upload'}
          </button>
        </form>}
    </dialog>
  );
}
