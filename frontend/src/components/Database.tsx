import { useEffect, useState } from 'react';
import type { WebContainer } from '@webcontainer/api';

export default function Database({ container }: { container?: WebContainer }) {
  const [data, setData] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    container?.fs.readFile('.data/store.json', 'utf-8').then(text => {
      if (active) setData(JSON.stringify(JSON.parse(text), null, 2));
    }).catch(() => {
      if (active) setData('No readable local store. Start Preview for a Node or full-stack project that uses .data/store.json.');
    });
    return () => { active = false; };
  }, [container, revision]);
  return <section className="h-full overflow-auto p-6 text-gray-300">
    <button className="float-right text-blue-400" onClick={() => refresh(n => n + 1)}>Refresh</button>
    <h2 className="text-lg font-semibold">Local data</h2>
    <p className="my-3 text-sm text-gray-400">Read-only snapshot of .data/store.json. Data expires when you leave this workspace.</p>
    <pre className="text-sm whitespace-pre-wrap break-words">{data || 'Waiting for WebContainer…'}</pre>
  </section>;
}
