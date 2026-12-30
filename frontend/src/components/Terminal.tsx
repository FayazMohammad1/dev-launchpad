import { useEffect, useRef } from 'react';
import { Terminal as TerminalIcon } from 'lucide-react';

interface TerminalProps {
  output: string[];
}

function Terminal({ output }: TerminalProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new output arrives
  useEffect(() => {
    if (scrollContainerRef.current) {
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
        }
      });
    }
  }, [output]);

  return (
    <div className="h-full flex flex-col bg-[var(--panel)] border-t border-[var(--line)]">
      {/* Terminal Header */}
      <div className="flex items-center bg-[var(--raised)] border-b border-[var(--line)] px-4 py-2">
        <TerminalIcon className="w-4 h-4 text-[color:var(--muted)] mr-2" />
        <span className="text-xs text-[color:var(--ink)] font-medium">TERMINAL</span>
      </div>

      {/* Terminal Output */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed bg-[var(--panel)]"
      >
        {output.length > 0 ? (
          <div className="text-[color:var(--ink)] whitespace-pre-wrap break-words">
            {output.map((line, index) => (
              <div key={index}>{renderLine(line)}</div>
            ))}
          </div>
        ) : (
          <div className="text-[color:var(--muted)] text-xs">Waiting for project output…</div>
        )}
      </div>
    </div>
  );
}

function renderLine(line: string) {
  const hmrMatch = line.match(/^(\d{2}:\d{2}:\d{2})\s+\[(vite)\]\s+(hmr update)\s+(.+)$/i);
  if (hmrMatch) {
    const [, time, vite, updateLabel, files] = hmrMatch;
    return (
      <span>
        <span className="text-[color:var(--muted)]">{time} </span>
        <span className="text-[color:var(--accent)]">[{vite}] </span>
        <span className="text-[color:var(--green)]">{updateLabel} </span>
        <span className="text-[color:var(--ink)]">{files}</span>
      </span>
    );
  }

  const viteErrorMatch = line.match(
    /^(\d{2}:\d{2}:\d{2})\s+\[(vite)\]\s+Internal server error:\s+(.+?):\s+(.+)$/i
  );
  if (viteErrorMatch) {
    const [, time, vite, file, message] = viteErrorMatch;
    return (
      <span>
        <span className="text-[color:var(--muted)]">{time} </span>
        <span className="text-[color:var(--accent)]">[{vite}] </span>
        <span className="text-red-400">Internal server error: </span>
        <span className="text-[color:var(--ink)]">{file}: </span>
        <span className="text-red-400">{message}</span>
      </span>
    );
  }

  const viteStatusMatch = line.match(/^(\d{2}:\d{2}:\d{2})\s+\[(vite)\]\s+(.+)$/i);
  if (viteStatusMatch) {
    const [, time, vite, message] = viteStatusMatch;
    const isError = message.toLowerCase().includes('error');
    return (
      <span>
        <span className="text-[color:var(--muted)]">{time} </span>
        <span className="text-[color:var(--accent)]">[{vite}] </span>
        <span className={isError ? 'text-red-400' : 'text-[color:var(--ink)]'}>{message}</span>
      </span>
    );
  }

  if (line.trim().startsWith('>') && line.includes('|')) {
    return <span className="text-red-400">{line}</span>;
  }

  if (line.includes('^') && line.trim().length < 50) {
    return <span className="text-red-400">{line}</span>;
  }

  if (line.trim().startsWith('Plugin:') || line.trim().startsWith('File:')) {
    return <span className="text-yellow-400">{line}</span>;
  }

  if (line.includes('warning') || line.startsWith('warn')) {
    return <span className="text-yellow-400">{line}</span>;
  }

  if (line.startsWith('error') || line.startsWith('Error')) {
    return <span className="text-red-400">{line}</span>;
  }

  if (line.trim().startsWith('at ')) {
    return <span className="text-[color:var(--muted)]">{line}</span>;
  }

  if (line.startsWith('$')) {
    return <span className="text-[color:var(--green)]">{line}</span>;
  }

  if (line.includes('➜')) {
    return renderLineWithUrl(line);
  }

  return <span className="text-[color:var(--ink)]">{line}</span>;
}

function renderLineWithUrl(line: string) {
  const urlMatch = line.match(/(https?:\/\/\S+)/i);
  if (!urlMatch) {
    return <span className="text-[color:var(--ink)]">{line}</span>;
  }

  const url = urlMatch[0];
  const [before, after] = line.split(url);

  return (
    <span>
      <span className="text-[color:var(--ink)]">{before}</span>
      <span className="text-[color:var(--accent)]">{url}</span>
      <span className="text-[color:var(--ink)]">{after}</span>
    </span>
  );
}

export default Terminal;
