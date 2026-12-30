import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Eye,
  Code,
  Database,
  Settings,
  Github,
  CheckCircle2,
  Download,
  Sun,
  Moon,
  PanelLeft,
  FolderTree,
  TerminalSquare,
} from 'lucide-react';
import JSZip from 'jszip';
import { Panel, PanelGroup, PanelResizeHandle, ImperativePanelHandle } from 'react-resizable-panels';

import Steps from '../components/Steps';
import FileExplorer from '../components/FileExplorer';
import CodeEditor from '../components/CodeEditor';
import Terminal from '../components/Terminal';
import Preview from '../components/Preview';
import { useWebContainer } from '../hooks/useWebContainer';
import GitHubDialog from '../components/GitHubDialog';
import DatabaseView from '../components/Database';
import parseBoltArtifact, { shareable, validPath } from '../lib/boltParser';
import { messageFor } from '../lib/errors';
import { useProjectSave } from '../hooks/useProjectSave';
import type { Entry } from '../lib/account';
import { loadTemplate } from '../lib/template';
import { chatMessages, discussionText, hasOpenPlan, readChat, type Message, type Mode } from '../lib/chat';
import { CHAT_URL } from '../lib/config';

type ViewMode = 'code' | 'preview' | 'database' | 'settings';
type Theme = 'dark' | 'light';
interface WorkspaceProps {
  id: string;
  owner: string;
  entry: Entry;
  theme: Theme;
  onThemeToggle: () => void;
}

function Workspace({ theme, onThemeToggle, entry, id, owner }: WorkspaceProps) {
  const navigate = useNavigate();
  const { initialMode, snapshot } = entry;
  const { prompt, files: initialFiles, projectType, history } = snapshot;
  const [template, setTemplate] = useState(snapshot.template);
  const [viewMode, changeView] = useState<ViewMode>('preview');
  const [selectedFile, setSelectedFile] = useState<string>(
    initialFiles?.['src/App.tsx'] !== undefined ? 'src/App.tsx' : 'server/index.js',
  );
  const [projectFiles, setProjectFiles] = useState<Record<string, string>>(() => initialFiles || {});
  const explorerPanelRef = useRef<ImperativePanelHandle | null>(null);
  const terminalPanelRef = useRef<ImperativePanelHandle | null>(null);
  const sidebar = useRef<ImperativePanelHandle>(null);
  const [compact, setCompact] = useState(window.innerWidth < 760);
  const [mobileChat, setMobileChat] = useState(true);
  useEffect(() => {
    const resize = () => setCompact(window.innerWidth < 760);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (compact) explorerPanelRef.current?.collapse();
    else explorerPanelRef.current?.expand();
  }, [compact]);
  const toggle = (panel: ImperativePanelHandle | null) =>
    panel?.isCollapsed() ? panel.expand() : panel?.collapse();
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const savedChangesRef = useRef<Record<string, string>>({ ...snapshot.edits });
  const deletedFilesRef = useRef<Set<string>>(new Set(snapshot.deleted));

  const [publishedUrl, setPublishedUrl] = useState(
    snapshot.publishedUrl?.startsWith('https://github.com/') ? snapshot.publishedUrl : '',
  );
  const [publishOpen, setPublishOpen] = useState(false);
  const [run, setRun] = useState(!!history.length && !!template);
  function setViewMode(mode: ViewMode) {
    if (mode === 'preview' && !sending && messages.some((m) => m.role === 'model' && m.mode === 'build'))
      setRun(true);
    setMobileChat(false);
    changeView(mode);
  }

  const [messages, setMessages] = useState<Message[]>(history);
  const [pending, setPending] = useState<Message | null>(null);
  const [retry, setRetry] = useState<Message | null>(null);
  const [stream, setStream] = useState('');
  const request = useRef<AbortController | null>(null);
  const sending = !!pending;
  const [chatError, setChatError] = useState<string | null>(null);

  const onLock = useCallback((contents: string, manifest: string) => {
    setProjectFiles((prev) =>
      prev['package.json'] === manifest && prev['package-lock.json'] !== contents
        ? { ...prev, 'package-lock.json': contents }
        : prev,
    );
  }, []);
  const { container, status, output, restart } = useWebContainer(projectFiles, run, onLock);

  const handleSaveFile = async (path: string, content: string) => {
    if (sending) throw new Error('Wait for the current generation to finish before saving.');
    setProjectFiles((prev) => ({ ...prev, [path]: content }));
    savedChangesRef.current[path] = content;
    deletedFilesRef.current.delete(path);
  };

  const handleSelectFile = (path: string) => {
    if (compact) explorerPanelRef.current?.collapse();
    if (path === selectedFile) return;
    if (hasUnsavedChanges && !window.confirm('Discard unsaved changes to this file?')) return;
    setHasUnsavedChanges(false);
    setSelectedFile(path);
  };

  const handleFileRename = (oldPath: string, newPath: string): boolean => {
    if (sending || !validPath(newPath)) return false;
    if (Object.keys(projectFiles).some((path) => path === newPath || path.startsWith(`${newPath}/`)))
      return false;
    if (hasUnsavedChanges && !window.confirm('Discard unsaved changes before renaming this file?'))
      return false;

    const content = projectFiles[oldPath];
    if (content === undefined) return false;
    setProjectFiles((prev) => {
      const next = { ...prev, [newPath]: content };
      delete next[oldPath];
      return next;
    });
    delete savedChangesRef.current[oldPath];
    savedChangesRef.current[newPath] = content;
    deletedFilesRef.current.add(oldPath);
    deletedFilesRef.current.delete(newPath);
    setHasUnsavedChanges(false);
    if (selectedFile === oldPath) setSelectedFile(newPath);
    return true;
  };

  const send = useCallback(
    async (text: string, mode: Mode): Promise<boolean> => {
      const trimmed = text.trim();
      if (!trimmed || request.current) return false;
      if (hasUnsavedChanges) {
        setChatError('Save your file changes before sending a follow-up.');
        return false;
      }

      const pendingUser: Message = { role: 'user', content: trimmed, mode };
      const nextMessages = [...messages, pendingUser];

      const controller = new AbortController();
      request.current = controller;
      setRetry(null);
      setPending(pendingUser);
      setStream('');
      setChatError(null);

      try {
        const building = mode === 'build';
        const firstBuild = building && !messages.some((m) => m.role === 'model' && m.mode === 'build');
        // A planning session has no starter. Resolve it from the entire discussion
        // and only mount it together with a successful implementation.
        const starter =
          building && !template
            ? await loadTemplate(
                nextMessages.map((m) => m.content).join('\n'),
                projectType,
                AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
              )
            : undefined;
        const selected = starter?.template ?? template;
        const conversation = chatMessages(nextMessages, mode, selected?.prompts);
        const requiresFiles = firstBuild || (building && hasOpenPlan(messages));
        if (requiresFiles) {
          conversation[conversation.length - 1].content +=
            '\n\nImplement the complete project now, incorporating the latest revisions from our discussion. Return all new and changed files.';
        }
        const res = await fetch(CHAT_URL, {
          method: 'POST',
          credentials: 'include',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'X-Liftoff-User': owner },
          body: JSON.stringify({
            stream: true,
            mode,
            messages: conversation,
            projectType: selected?.projectType ?? projectType,
            modifications: !building
              ? undefined
              : {
                  files: Object.fromEntries(
                    Object.entries(savedChangesRef.current).filter(
                      ([path]) => shareable(path) && path !== 'package-lock.json',
                    ),
                  ),
                  deleted: Array.from(deletedFilesRef.current),
                },
          }),
        });

        const raw = await readChat(res, (value) => setStream(discussionText(value, mode)), controller.signal);
        const content = discussionText(raw, mode);
        if (!content.trim()) throw new Error('No usable reply received. Please retry.');
        if (controller.signal.aborted) return false;
        const modelMessage: Message = { role: 'model', mode, content };
        const newFiles = mode === 'build' ? parseBoltArtifact(content) : {};
        if (requiresFiles && !Object.keys(newFiles).length) {
          throw new Error('No project files returned. Try a more specific request.');
        }
        const files = { ...projectFiles, ...starter?.files, ...newFiles };
        if (Object.keys(newFiles).length) {
          setRun(true);
          setProjectFiles(files);
          if (firstBuild) {
            setSelectedFile(files['src/App.tsx'] !== undefined ? 'src/App.tsx' : 'server/index.js');
            changeView('preview');
            setMobileChat(false);
          }
        }
        const history = [...nextMessages, modelMessage];
        setMessages(history);
        if (starter) setTemplate(starter.template);
        for (const path of Object.keys(newFiles)) {
          delete savedChangesRef.current[path];
          deletedFilesRef.current.delete(path);
        }

        return true;
      } catch (error) {
        setRetry(pendingUser);
        setChatError(
          controller.signal.aborted ? 'Response stopped. Your files are unchanged.' : messageFor(error),
        );
        return false;
      } finally {
        request.current = null;
        setPending(null);
      }
    },
    [messages, hasUnsavedChanges, template, owner, projectFiles, projectType],
  );

  const started = useRef(false);
  useEffect(() => {
    if (!initialMode || started.current) return;
    started.current = true;
    void send(prompt, initialMode);
    // Never repeat a paid request on reload or forward navigation.
    navigate('/builder/' + id, { replace: true, state: null });
  }, [initialMode, id, navigate, prompt, send]);
  useEffect(() => () => request.current?.abort(), []);

  const handleDownload = async () => {
    try {
      const zip = new JSZip();

      if (projectFiles) {
        Object.entries(projectFiles).forEach(([path, content]) => {
          zip.file(path, content as string);
        });
      }

      const blob = await zip.generateAsync({ type: 'blob' });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'project.zip';

      document.body.appendChild(a);
      a.click();
      a.remove();

      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Download failed', error);
      setChatError('Could not create the ZIP. Please retry or publish to GitHub.');
    }
  };

  const title =
    messages
      .find((m) => m.role === 'model' && m.content.includes('<boltArtifact'))
      ?.content.match(/<boltArtifact[^>]*title="([^"]+)"/)?.[1] ||
    prompt ||
    'New project';
  const project = useMemo(
    () => ({
      title,
      prompt,
      projectType: template?.projectType ?? projectType,
      template,
      history: messages,
      files: projectFiles,
      edits: { ...savedChangesRef.current },
      deleted: [...deletedFilesRef.current],
      publishedUrl,
    }),
    [title, prompt, template, projectType, messages, projectFiles, publishedUrl],
  );
  const save = useProjectSave(id, owner, entry.revision, project);
  const unsafe = hasUnsavedChanges || sending || save.status === 'Saving…' || !!save.error;
  useEffect(() => {
    if (!unsafe) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsafe]);
  const handleBack = () => {
    if (!unsafe || window.confirm('Leave now? Unfinished changes may be lost.')) navigate('/');
  };
  const planning = !template;
  const disabled = planning || sending || hasUnsavedChanges;
  const tabs = [
    ['preview', Eye, 'Preview'],
    ['code', Code, 'Code'],
    ['database', Database, 'Database'],
  ] as const;
  return (
    <div className="studio">
      {publishOpen && (
        <GitHubDialog
          onPublished={setPublishedUrl}
          files={projectFiles}
          close={() => setPublishOpen(false)}
        />
      )}
      <header className="bar">
        <button className="brand" title="Back to Liftoff" onClick={handleBack}>
          <img src="/liftoff.svg" alt="Liftoff" />
        </button>
        <button
          className="btn"
          title="Toggle messages"
          onClick={() => (compact ? setMobileChat(!mobileChat) : toggle(sidebar.current))}
        >
          <PanelLeft />
        </button>
        <strong className="project truncate" title={title}>
          {title}
        </strong>
        <span className="save-state" role="status">
          {hasUnsavedChanges ? 'Unsaved edits' : save.status}
        </span>
        <nav className="segment">
          {tabs.map(([mode, Icon, label]) => (
            <button
              disabled={planning && mode !== 'preview'}
              key={mode}
              className="btn"
              title={label}
              aria-pressed={viewMode === mode && !(compact && mobileChat)}
              onClick={() => setViewMode(mode)}
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <button
          className="btn"
          disabled={planning}
          title="Settings"
          aria-pressed={viewMode === 'settings'}
          onClick={() => setViewMode('settings')}
        >
          <Settings />
        </button>
        <button className="btn" title="Toggle workspace theme" onClick={onThemeToggle}>
          {theme === 'dark' ? <Sun /> : <Moon />}
        </button>
        <button className="btn" title="Download ZIP" disabled={disabled} onClick={handleDownload}>
          <Download />
        </button>
        {publishedUrl && (
          <a
            className="btn published"
            href={publishedUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Open last published repository on GitHub"
            aria-label="Open last published repository on GitHub"
          >
            <CheckCircle2 />
            <span>Published</span>
          </a>
        )}
        <button
          className="btn primary"
          title="Publish to GitHub"
          disabled={disabled}
          onClick={() => setPublishOpen(true)}
        >
          <Github />
          {!publishedUrl && <span>Publish</span>}
        </button>
      </header>
      {save.error && (
        <div className="inline-error" role="alert">
          Save failed. {save.error}{' '}
          <button className="underline" onClick={save.retry}>
            Retry save
          </button>
        </div>
      )}
      <main className={compact ? (mobileChat ? 'mobile chat-open' : 'mobile') : ''}>
        <PanelGroup direction="horizontal">
          <Panel ref={sidebar} className="sidebar" defaultSize={31} minSize={23} maxSize={52} collapsible>
            <Steps
              initialMode={
                initialMode ?? messages[messages.length - 1]?.mode ?? (planning ? 'plan' : 'build')
              }
              retry={retry}
              messages={messages}
              pending={pending}
              stream={stream}
              error={chatError}
              send={send}
              stop={() => request.current?.abort()}
            />
          </Panel>
          <PanelResizeHandle className="divider" aria-label="Resize messages" />
          <Panel defaultSize={69} minSize={48} className="canvas">
            <div className="h-full" hidden={viewMode !== 'preview'}>
              {planning ? (
                <div className="waiting h-full">
                  <Eye />
                  {pending?.mode === 'build' ? (
                    <span className="shimmer">Building your project…</span>
                  ) : (
                    <span>Refine your plan in chat. Build it when you’re ready to preview.</span>
                  )}
                </div>
              ) : (
                <Preview
                  container={container}
                  status={status}
                  output={output}
                  restart={restart}
                  run={run}
                  start={() => setRun(true)}
                  generating={sending && !messages.length}
                  api={template?.projectType === 'node'}
                />
              )}
            </div>
            <div className="h-full flex flex-col" hidden={viewMode !== 'code'}>
              <div className="toolbar">
                <button className="btn" title="Toggle files" onClick={() => toggle(explorerPanelRef.current)}>
                  <FolderTree />
                  Files
                </button>
                <span className="truncate">
                  {template?.projectType} · {Object.keys(projectFiles).length} files
                </span>
                <button className="btn push" onClick={() => toggle(terminalPanelRef.current)}>
                  <TerminalSquare />
                  Terminal
                </button>
              </div>
              <PanelGroup direction="vertical">
                <Panel defaultSize={75} minSize={45}>
                  <PanelGroup direction="horizontal">
                    <Panel
                      ref={explorerPanelRef}
                      className="filepane"
                      defaultSize={25}
                      minSize={compact ? 44 : 16}
                      maxSize={48}
                      collapsible
                    >
                      <FileExplorer
                        onFileSelect={handleSelectFile}
                        selectedFile={selectedFile}
                        files={projectFiles}
                        onFileRename={handleFileRename}
                      />
                    </Panel>
                    <PanelResizeHandle className="divider" aria-label="Resize files" />
                    <Panel defaultSize={75} minSize={52}>
                      <CodeEditor
                        file={selectedFile}
                        readOnly={sending || selectedFile === 'package-lock.json'}
                        files={projectFiles}
                        theme={theme}
                        onSaveFile={handleSaveFile}
                        onDirtyChange={setHasUnsavedChanges}
                        onFileSelect={handleSelectFile}
                      />
                    </Panel>
                  </PanelGroup>
                </Panel>
                <PanelResizeHandle className="divider horizontal" aria-label="Resize terminal" />
                <Panel ref={terminalPanelRef} defaultSize={25} minSize={12} maxSize={55} collapsible>
                  <Terminal output={output} />
                </Panel>
              </PanelGroup>
            </div>
            {viewMode === 'database' && (
              <DatabaseView
                container={container}
                files={projectFiles}
                openPreview={() => setViewMode('preview')}
              />
            )}
            {viewMode === 'settings' && (
              <section className="sheet">
                <h2>Workspace settings</h2>
                <p>
                  {template?.projectType} · {status.error || status.phase}
                </p>
                <button className="btn outline" onClick={onThemeToggle}>
                  Switch to {theme === 'dark' ? 'light' : 'dark'} mode
                </button>
                <button className="btn outline" disabled={!run} onClick={restart}>
                  Reinstall dependencies and restart
                </button>
                <button
                  className="btn outline"
                  onClick={() => {
                    handleSelectFile('package.json');
                    setViewMode('code');
                  }}
                >
                  Edit package.json
                </button>
              </section>
            )}
          </Panel>
        </PanelGroup>
      </main>
    </div>
  );
}

export default Workspace;
