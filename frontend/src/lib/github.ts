import { shareable } from './boltParser.ts';

export type Repository = { full_name: string; default_branch: string; html_url: string };

export async function publish(token: string, name: string, isPrivate: boolean,
  files: Record<string, string>, created: (repo: Repository) => void, retry?: Repository) {
  async function request(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
    const response = await fetch('https://api.github.com' + path, {
      method, redirect: 'error',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.errors?.[0]?.message || result.message || 'GitHub request failed');
    return result;
  }

  const tree = Object.entries(files).filter(([path]) => shareable(path))
    .map(([path, content]) => ({ path, content, type: 'blob', mode: '100644' }));
  if (!tree.length) throw new Error('Select files to upload.');
  const repo: Repository = retry || await request('/user/repos', {
    name: name.trim(), private: isPrivate, auto_init: true,
  });
  created(repo);
  const root = '/repos/' + repo.full_name;
  const branch = repo.default_branch.split('/').map(encodeURIComponent).join('/');
  const parent = await request(root + '/commits/' + branch);
  const snapshot = await request(root + '/git/trees', { base_tree: parent.commit.tree.sha, tree });
  const commit = await request(root + '/git/commits', {
    message: 'Add project from Dev Launchpad', tree: snapshot.sha, parents: [parent.sha],
  });
  await request(root + '/git/refs/heads/' + branch, { sha: commit.sha, force: false }, 'PATCH');
  return repo.html_url;
}
