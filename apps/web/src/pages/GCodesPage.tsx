import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Code2,
  Eye,
  FileCode2,
  FolderOpen,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { GCodeFileDto } from '@cnc/shared';
import { apiClient, ApiError } from '../lib/apiClient';
import type { GCodeListResponse } from '../lib/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GCodeCanvas } from '../components/GCodeCanvas';
import { Modal } from '../components/Modal';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';

const ALLOWED_EXTS = ['.nc', '.gcode', '.ncf', '.tap', '.txt'];

function highlightGCodeLine(line: string): ReactNode {
  const trimmed = line.trim();
  if (!trimmed) return <span>&nbsp;</span>;
  if (trimmed === '%') {
    return <span className="text-[#A1A1A1]">{line}</span>;
  }

  // Split out parenthetical and semicolon comments first
  const parts: ReactNode[] = [];
  let cursor = 0;
  const commentRegex = /\([^)]*\)|;.*$/g;
  let match = commentRegex.exec(line);

  const renderCodeChunk = (chunk: string, keyPrefix: string) => {
    const tokenRegex = /([A-Z][+-]?(?:\d+\.?\d*|\.\d+)?)|([^A-Z]+)/gi;
    let tMatch = tokenRegex.exec(chunk);
    let idx = 0;
    while (tMatch !== null) {
      const tok = tMatch[0];
      const upper = tok.toUpperCase();
      if (upper.startsWith('G')) {
        parts.push(
          <span key={`${keyPrefix}-${idx}`} className="font-semibold text-[#22D3EE]">
            {tok}
          </span>,
        );
      } else if (
        upper.startsWith('M') ||
        upper.startsWith('F') ||
        upper.startsWith('O')
      ) {
        parts.push(
          <span key={`${keyPrefix}-${idx}`} className="font-semibold text-[#FF6600]">
            {tok}
          </span>,
        );
      } else if (/^[XYZIJR]/i.test(upper)) {
        parts.push(
          <span key={`${keyPrefix}-${idx}`} className="text-white">
            {tok}
          </span>,
        );
      } else if (tok === '%') {
        parts.push(
          <span key={`${keyPrefix}-${idx}`} className="text-[#A1A1A1]">
            {tok}
          </span>,
        );
      } else {
        parts.push(
          <span key={`${keyPrefix}-${idx}`} className="text-[#A1A1A1]">
            {tok}
          </span>,
        );
      }
      idx += 1;
      tMatch = tokenRegex.exec(chunk);
    }
  };

  let segIdx = 0;
  while (match !== null) {
    if (match.index > cursor) {
      renderCodeChunk(line.slice(cursor, match.index), `c${segIdx}`);
    }
    parts.push(
      <span key={`cmt${segIdx}`} className="text-[#34D399]">
        {match[0]}
      </span>,
    );
    cursor = match.index + match[0].length;
    segIdx += 1;
    match = commentRegex.exec(line);
  }
  if (cursor < line.length) {
    renderCodeChunk(line.slice(cursor), `tail`);
  }

  return <>{parts}</>;
}

export function GCodesPage() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const [search, setSearch] = useState('');
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editorMode, setEditorMode] = useState<'view' | 'edit'>('view');
  const [selectedLineNumber, setSelectedLineNumber] = useState<number | null>(
    null,
  );

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [newFolder, setNewFolder] = useState('01_Production_Mill');
  const [deleteTarget, setDeleteTarget] = useState<GCodeFileDto | null>(null);

  const gcodesQuery = useQuery({
    queryKey: ['gcodes'],
    queryFn: () => apiClient.get<GCodeListResponse>('/api/gcodes'),
  });

  const allFiles = gcodesQuery.data?.files ?? [];

  // Open ?file=<id> deep-link (or first file on initial load)
  useEffect(() => {
    if (allFiles.length === 0) return;
    const requestedId = searchParams.get('file');
    if (requestedId && allFiles.some((f) => f.id === requestedId)) {
      setOpenTabIds((prev) =>
        prev.includes(requestedId) ? prev : [...prev, requestedId],
      );
      setActiveTabId(requestedId);
      return;
    }
    if (openTabIds.length === 0) {
      const firstId = allFiles[0].id;
      setOpenTabIds([firstId]);
      setActiveTabId(firstId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allFiles.length, searchParams]);

  const activeFile = allFiles.find((f) => f.id === activeTabId) ?? null;
  const activeContent = activeFile
    ? (drafts[activeFile.id] ?? activeFile.content)
    : '';
  const isActiveDirty = Boolean(
    activeFile &&
      drafts[activeFile.id] !== undefined &&
      drafts[activeFile.id] !== activeFile.content,
  );

  const filteredFolders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map: Record<string, GCodeFileDto[]> = {};
    for (const file of allFiles) {
      if (
        q &&
        !file.fileName.toLowerCase().includes(q) &&
        !file.folder.toLowerCase().includes(q)
      ) {
        continue;
      }
      if (!map[file.folder]) map[file.folder] = [];
      map[file.folder].push(file);
    }
    return map;
  }, [allFiles, search]);

  const openFileTab = (file: GCodeFileDto) => {
    setOpenTabIds((prev) =>
      prev.includes(file.id) ? prev : [...prev, file.id],
    );
    setActiveTabId(file.id);
    setSelectedLineNumber(null);
  };

  const closeTab = (id: string) => {
    setOpenTabIds((prev) => {
      const next = prev.filter((item) => item !== id);
      if (activeTabId === id) {
        setActiveTabId(next.length > 0 ? next[next.length - 1] : null);
      }
      return next;
    });
    setDrafts((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const saveMutation = useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) =>
      apiClient.put<GCodeFileDto>(`/api/gcodes/${id}`, { content }),
    onSuccess: (updated) => {
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      notify(
        `Saved ${updated.fileName} (${updated.linesCount} lines, ${updated.sizeKb.toFixed(2)} KB).`,
        'success',
      );
      void queryClient.invalidateQueries({ queryKey: ['gcodes'] });
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to save G-Code file.',
        'error',
      );
    },
  });

  const createMutation = useMutation({
    mutationFn: (payload: {
      fileName: string;
      folder: string;
      content: string;
    }) => apiClient.post<GCodeFileDto>('/api/gcodes', payload),
    onSuccess: (created) => {
      notify(`Created ${created.fileName}.`, 'success');
      setNewModalOpen(false);
      setNewFileName('');
      void queryClient.invalidateQueries({ queryKey: ['gcodes'] });
      setOpenTabIds((prev) =>
        prev.includes(created.id) ? prev : [...prev, created.id],
      );
      setActiveTabId(created.id);
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to create file.',
        'error',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/gcodes/${id}`),
    onSuccess: (_res, id) => {
      notify('G-Code file deleted.', 'info');
      setDeleteTarget(null);
      closeTab(id);
      void queryClient.invalidateQueries({ queryKey: ['gcodes'] });
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to delete file.',
        'error',
      );
    },
  });

  // Ctrl+S / Cmd+S shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        if (!activeFile) return;
        event.preventDefault();
        if (isActiveDirty && !saveMutation.isPending) {
          saveMutation.mutate({
            id: activeFile.id,
            content: activeContent,
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFile, activeContent, isActiveDirty, saveMutation]);

  const handleUpload = async (file: File) => {
    if (!ALLOWED_EXTS.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      notify(
        `Invalid extension. Allowed: ${ALLOWED_EXTS.join(', ')}`,
        'error',
      );
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      notify('G-Code file exceeds 2 MB size limit.', 'error');
      return;
    }
    const content = await file.text();
    createMutation.mutate({
      fileName: file.name,
      folder: '01_Production_Mill',
      content,
    });
  };

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!newFileName.trim()) return;
    createMutation.mutate({
      fileName: newFileName.trim(),
      folder: newFolder.trim() || '01_Production_Mill',
      content: `%\nO1000 (${newFileName.trim().toUpperCase()})\nG21 G90 G00 X0 Y0\nG01 X50 Y0 F400\nG01 X50 Y30\nG01 X0 Y30\nG01 X0 Y0\nM30\n%`,
    });
  };

  const lines = useMemo(() => activeContent.split(/\r?\n/), [activeContent]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.2em] text-[#A1A1A1]">
            TOOLING & RESOURCES // CNC PROGRAMS
          </div>
          <h1 className="text-2xl font-bold tracking-wide text-white md:text-[28px]">
            G-Codes &amp; 2D Toolpath
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={uploadInputRef}
            type="file"
            accept=".nc,.gcode,.ncf,.tap,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            className="flex min-h-[42px] items-center gap-2 border border-[#333333] bg-[#292929] px-3.5 text-xs uppercase tracking-[0.14em] text-white hover:border-[#FF6600]"
          >
            <Upload className="h-4 w-4 text-[#FF6600]" />
            Upload
          </button>
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="flex min-h-[42px] items-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90"
          >
            <Plus className="h-4 w-4" />
            New File
          </button>
        </div>
      </div>

      {/* 3-Pane Responsive Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Pane: Folder Directory */}
        <TerminalPanel className="flex flex-col lg:col-span-3">
          <div className="border-b border-[#333333] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1A1]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter files..."
                className="min-h-[38px] w-full border border-[#333333] bg-[#292929] pr-2 pl-8 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
          </div>
          <div className="max-h-[340px] flex-1 overflow-y-auto p-2 lg:max-h-[600px]">
            {gcodesQuery.isLoading ? (
              <div className="p-4 text-center text-[11px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                LOADING...
              </div>
            ) : Object.keys(filteredFolders).length === 0 ? (
              <div className="p-4 text-center text-xs text-[#A1A1A1]">
                No G-Code files found.
              </div>
            ) : (
              Object.entries(filteredFolders).map(([folder, files]) => (
                <div key={folder} className="mb-3">
                  <div className="mb-1 flex items-center gap-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#FF6600]">
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span className="truncate">{folder}</span>
                  </div>
                  <ul className="space-y-1">
                    {files.map((file) => {
                      const active = file.id === activeTabId;
                      return (
                        <li
                          key={file.id}
                          className={`group flex items-center justify-between border px-2 py-2 ${
                            active
                              ? 'border-[#FF6600]/40 bg-[#FF6600]/10 text-white'
                              : 'border-transparent text-[#A1A1A1] hover:bg-[#292929] hover:text-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => openFileTab(file)}
                            className="flex min-w-0 flex-1 items-start gap-2 text-left"
                          >
                            <FileCode2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#22D3EE]" />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold">
                                {file.fileName}
                              </div>
                              <div className="text-[10px] text-[#A1A1A1]">
                                {file.linesCount} lines · {file.sizeKb.toFixed(2)} KB
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${file.fileName}`}
                            onClick={() => setDeleteTarget(file)}
                            className="p-1 text-[#A1A1A1] opacity-70 hover:text-[#F87171] hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </div>
        </TerminalPanel>

        {/* Center Pane: Multi-Tab Viewer / Editor */}
        <TerminalPanel className="flex flex-col lg:col-span-5">
          {/* Tabs Bar */}
          <div className="flex items-center overflow-x-auto border-b border-[#333333] bg-[#151515]">
            {openTabIds.map((id) => {
              const f = allFiles.find((item) => item.id === id);
              if (!f) return null;
              const isSelected = id === activeTabId;
              const dirty =
                drafts[id] !== undefined && drafts[id] !== f.content;
              return (
                <div
                  key={id}
                  className={`flex shrink-0 items-center border-r border-[#333333] ${
                    isSelected
                      ? 'border-t-2 border-t-[#FF6600] bg-[#1C1C1C] text-white'
                      : 'text-[#A1A1A1] hover:bg-[#292929]/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTabId(id);
                      setSelectedLineNumber(null);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 text-[11px]"
                  >
                    {dirty && (
                      <span
                        title="Unsaved changes"
                        className="h-2 w-2 rounded-full bg-[#FF6600]"
                      />
                    )}
                    <span>{f.fileName}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${f.fileName}`}
                    onClick={() => closeTab(id)}
                    className="pr-2 text-[#A1A1A1] hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Mode Toolbar */}
          <div className="flex items-center justify-between border-b border-[#333333] px-3 py-2">
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setEditorMode('view')}
                className={`flex items-center gap-1 border px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] ${
                  editorMode === 'view'
                    ? 'border-[#22D3EE]/50 bg-[#22D3EE]/10 text-[#22D3EE]'
                    : 'border-[#333333] bg-[#292929] text-[#A1A1A1]'
                }`}
              >
                <Eye className="h-3 w-3" />
                View
              </button>
              <button
                type="button"
                onClick={() => setEditorMode('edit')}
                className={`flex items-center gap-1 border px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] ${
                  editorMode === 'edit'
                    ? 'border-[#FF6600]/50 bg-[#FF6600]/10 text-[#FF6600]'
                    : 'border-[#333333] bg-[#292929] text-[#A1A1A1]'
                }`}
              >
                <Code2 className="h-3 w-3" />
                Edit
              </button>
            </div>

            {activeFile && (
              <button
                type="button"
                disabled={!isActiveDirty || saveMutation.isPending}
                onClick={() =>
                  saveMutation.mutate({
                    id: activeFile.id,
                    content: activeContent,
                  })
                }
                className={`flex items-center gap-1.5 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] disabled:opacity-40 ${
                  isActiveDirty
                    ? 'bg-[#FF6600] text-white hover:bg-[#FF6600]/90'
                    : 'border border-[#333333] bg-[#292929] text-[#A1A1A1]'
                }`}
              >
                <Save className="h-3 w-3" />
                {saveMutation.isPending ? 'Saving...' : 'Save'}
              </button>
            )}
          </div>

          {/* Body */}
          {!activeFile ? (
            <div className="flex flex-1 items-center justify-center p-8 text-xs text-[#A1A1A1]">
              Select a program file from the directory.
            </div>
          ) : editorMode === 'view' ? (
            <div className="max-h-[480px] flex-1 overflow-auto bg-[#151515] font-mono text-xs leading-6 lg:max-h-[540px]">
              {lines.map((line, idx) => {
                const lineNum = idx + 1;
                const isSelected = selectedLineNumber === lineNum;
                return (
                  <button
                    key={lineNum}
                    type="button"
                    onClick={() =>
                      setSelectedLineNumber(isSelected ? null : lineNum)
                    }
                    className={`flex w-full text-left transition-colors ${
                      isSelected
                        ? 'bg-[#FF6600]/20 ring-1 ring-inset ring-[#FF6600]/60'
                        : 'hover:bg-[#292929]/50'
                    }`}
                  >
                    <span className="w-11 shrink-0 select-none border-r border-[#333333] pr-2 text-right tabular-nums text-[#A1A1A1]/70">
                      {lineNum}
                    </span>
                    <span className="flex-1 whitespace-pre px-3">
                      {highlightGCodeLine(line)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex h-[480px] flex-1 overflow-hidden bg-[#151515] lg:h-[540px]">
              <div
                ref={gutterRef}
                className="w-11 shrink-0 overflow-hidden border-r border-[#333333] py-2 pr-2 text-right text-xs leading-6 tabular-nums text-[#A1A1A1]/70 select-none"
              >
                {lines.map((_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                ref={editorRef}
                value={activeContent}
                onScroll={(e) => {
                  if (gutterRef.current) {
                    gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [activeFile.id]: e.target.value,
                  }))
                }
                spellCheck={false}
                className="flex-1 resize-none overflow-auto bg-[#151515] px-3 py-2 text-xs leading-6 text-white focus:outline-none"
              />
            </div>
          )}
        </TerminalPanel>

        {/* Right Pane: Interactive 2D Toolpath Canvas */}
        <div className="lg:col-span-4 lg:h-[640px]">
          <GCodeCanvas
            content={activeContent}
            resetKey={activeFile?.id ?? 'none'}
            selectedLineNumber={selectedLineNumber}
          />
        </div>
      </div>

      {/* New File Modal */}
      <Modal
        open={newModalOpen}
        title="Create G-Code File"
        subtitle="NEW CNC PROGRAM"
        onClose={() => setNewModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              File Name (.nc, .gcode, .ncf, .tap, .txt)
            </label>
            <input
              type="text"
              required
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="PART_OP1.NC"
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Folder
            </label>
            <input
              type="text"
              required
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewModalOpen(false)}
              className="min-h-[40px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-[#A1A1A1] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="min-h-[40px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete G-Code File"
        message={`Delete "${deleteTarget?.fileName ?? ''}" from ${deleteTarget?.folder ?? ''}?`}
        confirmLabel="Delete File"
        destructive
        isBusy={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
