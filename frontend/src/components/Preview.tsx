import { RefreshCw, ExternalLink, Loader2 } from 'lucide-react';
import { useState } from 'react';
import type { Status } from '../lib/runtime';

export default function Preview({ status, output, restart }: {
  status: Status; output: string[]; restart: () => void;
}) {
  const [revision, setRevision] = useState(0);
  const { url, phase, error } = status;
  return (
    <div className="h-full flex flex-col bg-[#0d1117] text-gray-300 text-sm">
      <div className="flex items-center gap-4 px-4 py-3 border-b border-[#30363d]">
        <button title="Refresh preview" disabled={!url} onClick={() => setRevision(n => n + 1)}>
          <RefreshCw size={16} />
        </button>
        <span className="flex-1 truncate">{url || phase}</span>
        {url && <a title="Open in new tab" href={url} target="_blank" rel="noreferrer"><ExternalLink size={16} /></a>}
        {(url || error) && <button className="text-blue-400" onClick={restart}>Restart</button>}
      </div>
      {url ? <iframe key={revision} src={url} className="flex-1 bg-white border-0" title="Preview" /> :
        <div className="p-6 overflow-auto">
          {error ? <p role="alert" className="text-red-400">{error}</p> : <Loader2 className="animate-spin text-blue-500" />}
          <pre className="mt-4 text-xs whitespace-pre-wrap break-words">{output.slice(-40).join('\n')}</pre>
        </div>}
    </div>
  );
}
