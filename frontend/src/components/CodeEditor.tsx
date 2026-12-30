import Editor, { type Monaco } from "@monaco-editor/react";
import { Copy, Check, ChevronRight, File as FileIcon, Save } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import type { editor } from 'monaco-editor';

interface CodeEditorProps {
  readOnly?: boolean;
  file: string;
  files?: Record<string, string> | null;
  theme: "dark" | "light";
  onSaveFile: (path: string, content: string) => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  onFileSelect?: (path: string) => void;
}

interface BreadcrumbItem {
  path: string;
  name: string;
  isFolder: boolean;
}

function CodeEditor({ readOnly = false, file, files, theme, onSaveFile, onDirtyChange, onFileSelect }: CodeEditorProps) {
  const [content, setContent] = useState<string>(
    (files && files[file]) || ""
  );
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showBreadcrumbDropdown, setShowBreadcrumbDropdown] = useState<number | null>(null);
  const [breadcrumbExpandedPath, setBreadcrumbExpandedPath] = useState<string>("");
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationIdsRef = useRef<string[]>([]);

  const savedContent = files?.[file] ?? "";
  // Load content when file changes
  useEffect(() => {
    setContent(savedContent);
    onDirtyChange(false);
    setSaveError(null);
    
    // Wait for editor to update with new content before handling any pending scroll
    if (editorRef.current && monacoRef.current) {
      // Small delay to ensure editor has rendered the new content
      setTimeout(() => {
        // Trigger a custom event to notify that content is loaded
        window.dispatchEvent(new CustomEvent('editorContentLoaded'));
      }, 50);
    }
  }, [file, savedContent, onDirtyChange]);

  // Listen for scroll to line events from search
  useEffect(() => {
    const handleScrollToLine = (event: Event) => {
      const customEvent = event as CustomEvent<{ line: number }>;
      const line = customEvent.detail.line;
      
      if (editorRef.current && monacoRef.current) {
        // Scroll to line
        editorRef.current.revealLineInCenter(line);
        
        // Clear previous decorations
        if (decorationIdsRef.current.length > 0) {
          editorRef.current.deltaDecorations(decorationIdsRef.current, []);
        }
        
        // Add new decoration to highlight the line
        const newDecorations = [
          {
            range: monacoRef.current.Range.fromPositions(
              new monacoRef.current.Position(line, 1),
              new monacoRef.current.Position(line, 1000)
            ),
            options: {
              isWholeLine: true,
              className: 'highlighted-line',
              glyphMarginClassName: 'glyph-highlight',
            },
          },
        ];
        
        const decorationIds = editorRef.current.deltaDecorations([], newDecorations);
        decorationIdsRef.current = decorationIds;
      }
    };

    window.addEventListener('scrollToLine', handleScrollToLine);
    return () => window.removeEventListener('scrollToLine', handleScrollToLine);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowBreadcrumbDropdown(null);
      }
    };

    if (showBreadcrumbDropdown !== null) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showBreadcrumbDropdown]);

  // Update content on change
  const handleChange = (value: string | undefined) => {
    const updated = value ?? "";
    setContent(updated);
    onDirtyChange(updated !== (files?.[file] ?? ""));
    setSaveError(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveFile(file, content);
      onDirtyChange(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save file");
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getLanguage = (filename: string): string => {
    const ext = filename.split(".").pop()?.toLowerCase() || "";

    switch (ext) {
      case "tsx":
      case "ts":
        return "typescript";
      case "json":
        return "json";
      case "jsx":
      case "js":
        return "javascript";
      case "html":
        return "html";
      case "css":
        return "css";
      case "md":
        return "markdown";
      default:
        return "plaintext";
    }
  };

  const language = getLanguage(file);
  const pathParts = file.split("/");

  // Get items at a specific path level
  const getItemsAtPathLevel = (basePath: string): BreadcrumbItem[] => {
    if (!files) return [];
    
    const allPaths = Object.keys(files);
    const items = new Map<string, BreadcrumbItem>();

    allPaths.forEach((fullPath) => {
      const prefix = basePath ? basePath + "/" : "";
      
      if (fullPath.startsWith(prefix)) {
        const remainingPath = basePath ? fullPath.substring(prefix.length) : fullPath;
        const parts = remainingPath.split("/");
        
        if (parts.length > 0) {
          const itemName = parts[0];
          const itemPath = prefix + itemName;
          const isFolder = parts.length > 1;
          
          if (!items.has(itemPath)) {
            items.set(itemPath, {
              path: itemPath,
              name: itemName,
              isFolder,
            });
          }
        }
      }
    });

    return Array.from(items.values()).sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  };

  const handleBreadcrumbClick = (index: number) => {
    const isOpening = showBreadcrumbDropdown !== index;
    setShowBreadcrumbDropdown(isOpening ? index : null);
    // Set the base path for this breadcrumb level
    const basePath = index === 0 ? "" : pathParts.slice(0, index).join("/");
    setBreadcrumbExpandedPath(basePath);
  };

  const handleItemSelect = (itemPath: string, isItemFolder: boolean) => {
    if (isItemFolder) {
      // For folders, expand to show its contents
      setBreadcrumbExpandedPath(itemPath);
    } else if (onFileSelect) {
      // For files, open in editor
      onFileSelect(itemPath);
      setShowBreadcrumbDropdown(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[var(--panel)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-1 px-2 py-2 border-b border-[var(--line)]">
        <div className="flex flex-wrap items-center gap-0 text-sm relative min-w-0">
          {pathParts.map((part, index) => {
            // Calculate the base path for this breadcrumb level
            const levelBasePath = index === 0 ? "" : pathParts.slice(0, index).join("/");
            const isDropdownOpen = showBreadcrumbDropdown === index;
            
            // Get items to display based on expanded path or current level
            const currentDisplayPath = isDropdownOpen && breadcrumbExpandedPath !== levelBasePath 
              ? breadcrumbExpandedPath 
              : levelBasePath;
            const displayItems = getItemsAtPathLevel(currentDisplayPath);
            const items = getItemsAtPathLevel(levelBasePath);

            return (
              <div key={index} className="flex items-center relative">
                <button
                  onClick={() => handleBreadcrumbClick(index)}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--hover)] transition-colors ${
                    index === pathParts.length - 1 ? 'text-[color:var(--accent)] font-medium' : 'text-[color:var(--ink)]'
                  }`}
                >
                  <span className="text-xs">{part}</span>
                  {items.length > 0 && <ChevronRight className="w-3 h-3 flex-shrink-0" />}
                </button>

                {/* Dropdown for items */}
                {isDropdownOpen && displayItems.length > 0 && (
                  <div
                    ref={dropdownRef}
                    className="absolute top-full left-0 mt-0.5 bg-[var(--raised)] border border-[var(--line)] rounded shadow-lg z-50 min-w-[250px] max-h-[400px] overflow-y-auto"
                  >
                    {breadcrumbExpandedPath && breadcrumbExpandedPath !== levelBasePath && (
                      <div className="sticky top-0 bg-[var(--raised)] border-b border-[var(--line)] px-2 py-2">
                        <div className="text-xs text-[color:var(--muted)] truncate">{breadcrumbExpandedPath}</div>
                      </div>
                    )}
                    {displayItems.map((item) => (
                      <button
                        key={item.path}
                        onClick={() => handleItemSelect(item.path, item.isFolder)}
                        className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-[var(--hover)] transition-colors ${
                          file === item.path && !item.isFolder
                            ? 'bg-[var(--tint)] border-l-2 border-[var(--accent)] text-[color:var(--accent)]'
                            : 'text-[color:var(--ink)]'
                        }`}
                      >
                        {item.isFolder ? (
                          <ChevronRight className="w-3 h-3 text-[color:var(--muted)] flex-shrink-0" />
                        ) : (
                          <FileIcon className="w-3 h-3 text-[color:var(--accent)] flex-shrink-0" />
                        )}
                        <span>{item.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {saveError && <span className="text-xs text-red-400" role="alert">{saveError}</span>}
          {content !== (files?.[file] ?? "") && (
            <button
              onClick={handleSave}
              disabled={saving || readOnly}
              className="flex items-center gap-2 px-3 py-1.5 text-sm text-[color:var(--ink)] bg-[var(--action)] !text-white hover:opacity-90 disabled:bg-gray-600 rounded transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? "Saving..." : "Save"}
            </button>
          )}
          <button
            onClick={handleCopy}
            className="flex items-center gap-2 px-3 py-1.5 text-sm text-[color:var(--muted)] hover:text-[color:var(--ink)] hover:bg-[var(--hover)] rounded transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                Copy
              </>
            )}
          </button>
        </div>
      </div>

      {/* Editor */}
      <div className="flex-1 relative">
        <Editor
          height="100%"
          language={language}
          value={content}
          theme={theme === "light" ? "vs" : "vs-dark"}
          onChange={handleChange}
          onMount={(editor) => {
            editorRef.current = editor;
          }}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            lineNumbers: "on",
            scrollBeyondLastLine: true,
            automaticLayout: true,
            tabSize: 2,
            readOnly,
            wordWrap: "on",
            lineDecorationsWidth: 10,
            lineNumbersMinChars: 3,
          }}
          beforeMount={(monaco) => {
            monacoRef.current = monaco;
            
            // Configure TypeScript/JavaScript compiler options
            monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
              target: monaco.languages.typescript.ScriptTarget.ES2020,
              module: monaco.languages.typescript.ModuleKind.ESNext,
              jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
              jsxFactory: "React",
              jsxFragmentFactory: "React.Fragment",
              moduleResolution: monaco.languages.typescript.ModuleResolutionKind.Bundler,
              strict: true,
              esModuleInterop: true,
              skipLibCheck: true,
              forceConsistentCasingInFileNames: true,
              allowImportingTsExtensions: true,
              lib: ["ES2020", "DOM", "DOM.Iterable"],
            });

            // Add React type definitions
            monaco.languages.typescript.typescriptDefaults.addExtraLib(
              `
                declare namespace React {
                  interface ReactElement<P = any, T extends string | JSXElementConstructor<any> = string | JSXElementConstructor<any>> {
                    type: T;
                    props: P;
                    key: string | number | null;
                  }
                  type JSXElementConstructor<P> = (props: P & { children?: ReactNode }) => ReactElement<any, any> | null;
                  type ReactNode = ReactElement | string | number | ReactFragment | ReactPortal | boolean | null | undefined;
                  type ReactFragment = {} | Iterable<ReactNode>;
                  type ReactPortal = {
                    $$typeof: symbol;
                    key: null | string | number;
                    children: ReactNode;
                    containerInfo: any;
                    implementation: any;
                  };
                }
              `,
              "file:///node_modules/@types/react/index.d.ts"
            );

            // Add custom CSS for highlighted line
            const style = document.createElement('style');
            style.textContent = `
              .highlighted-line {
                background-color: rgba(120, 140, 160, 0.25) !important;
              }
              .glyph-highlight {
                background-color: rgba(120, 140, 160, 0.3) !important;
              }
            `;
            if (document.head) {
              document.head.appendChild(style);
            }
          }}
        />
        
        {/* Highlighted line indicator removed - using Monaco decorations instead */}
      </div>
    </div>
  );
}

export default CodeEditor;
