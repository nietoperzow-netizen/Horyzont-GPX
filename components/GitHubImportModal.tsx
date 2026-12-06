import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileCode,
  Folder,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  X
} from 'lucide-react';
import {
  DEFAULT_GITHUB_REPO_URL,
  GithubGpxFileItem,
  ParsedGithubTarget,
  batchFetchGpxFiles,
  fetchGithubGpxTree,
  fetchRawGpxFile,
  parseGithubRepoInput
} from '../services/githubGpxService';
import { calculateRouteDistanceKm, parseGpx } from '../services/gpxService';
import { Language } from '../translations';
import { SavedRoute, Waypoint } from '../types';
import RouteSilhouette from './RouteSilhouette';
import { Badge, Button, Card, FieldLabel, Input, cn } from './ui';

export interface ImportedGithubRoutePayload {
  name: string;
  route: Waypoint[];
  distanceKm: number;
  sourceRepo: string;
  sourcePath: string;
  gpxFileName: string;
}

interface GitHubImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedRoutes: SavedRoute[];
  defaultRepoUrl?: string;
  onSaveRepoUrl?: (url: string) => void;
  onImportRoutes: (routes: ImportedGithubRoutePayload[]) => void;
  lang: Language;
  labels: {
    githubModalTitle: string;
    githubModalSubtitle: string;
    labelGithubRepoUrl: string;
    placeholderGithubRepoUrl: string;
    btnFetchTree: string;
    btnRefreshTree: string;
    githubTreeSearchPlaceholder: string;
    githubSelectAll: string;
    githubSelectNew: string;
    githubDeselectAll: string;
    githubSelectedCount: string;
    githubBtnImportSelected: string;
    githubImportProgress: string;
    githubInCollection: string;
    githubPreviewTitle: string;
    githubPreviewEmpty: string;
    githubPreviewLoading: string;
    githubErrorRateLimit: string;
    githubErrorEmpty: string;
    btnCancel: string;
  };
}

export const GitHubIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
    />
  </svg>
);

const GitHubImportModal: React.FC<GitHubImportModalProps> = ({
  isOpen,
  onClose,
  savedRoutes,
  defaultRepoUrl = DEFAULT_GITHUB_REPO_URL,
  onSaveRepoUrl,
  onImportRoutes,
  labels
}) => {
  const [repoInput, setRepoInput] = useState(defaultRepoUrl || DEFAULT_GITHUB_REPO_URL);
  const [activeTarget, setActiveTarget] = useState<ParsedGithubTarget | null>(null);
  const [isLoadingTree, setIsLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [fileItems, setFileItems] = useState<GithubGpxFileItem[]>([]);
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');

  // Preview State
  const [inspectedFile, setInspectedFile] = useState<GithubGpxFileItem | null>(null);
  const [previewWaypoints, setPreviewWaypoints] = useState<Waypoint[] | null>(null);
  const [previewDistanceKm, setPreviewDistanceKm] = useState<number>(0);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Batch import progress state
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number }>({ current: 0, total: 0 });

  // Map of existing routes in collection for fast duplicate detection
  const existingRouteKeys = useMemo(() => {
    const set = new Set<string>();
    savedRoutes.forEach((r) => {
      if (r.sourceRepo && r.sourcePath) {
        set.add(`${r.sourceRepo}:${r.sourcePath}`);
      }
      if (r.gpxFileName) {
        set.add(r.gpxFileName.toLowerCase());
      }
      set.add(r.name.trim().toLowerCase());
    });
    return set;
  }, [savedRoutes]);

  const isFileInCollection = useCallback(
    (item: GithubGpxFileItem) => {
      return (
        existingRouteKeys.has(item.id) ||
        existingRouteKeys.has(item.name.toLowerCase()) ||
        existingRouteKeys.has(item.title.toLowerCase())
      );
    },
    [existingRouteKeys]
  );

  // Fetch tree helper with optional overrideUrl
  const handleFetchTree = useCallback(
    async (forceRefresh = false, overrideUrl?: string) => {
      const urlToUse = (overrideUrl !== undefined ? overrideUrl : repoInput).trim() || DEFAULT_GITHUB_REPO_URL;
      const parsed = parseGithubRepoInput(urlToUse);
      if (!parsed) {
        setTreeError(labels.githubErrorRateLimit);
        return;
      }

      setTreeError(null);
      setIsLoadingTree(true);
      setActiveTarget(parsed);
      if (onSaveRepoUrl) {
        onSaveRepoUrl(urlToUse);
      }
      if (overrideUrl !== undefined && overrideUrl !== repoInput) {
        setRepoInput(overrideUrl);
      }

      try {
        const result = await fetchGithubGpxTree(parsed, forceRefresh);
        setFileItems(result.files);
        if (result.files.length === 0) {
          setTreeError(labels.githubErrorEmpty);
        } else {
          // By default inspect the first file
          setInspectedFile(result.files[0]);
        }
      } catch (err: any) {
        if (err?.message === 'RATE_LIMIT') {
          setTreeError(labels.githubErrorRateLimit);
        } else if (err?.message === 'NOT_FOUND') {
          setTreeError(labels.githubErrorRateLimit);
        } else {
          setTreeError(labels.githubErrorRateLimit);
        }
        setFileItems([]);
      } finally {
        setIsLoadingTree(false);
      }
    },
    [repoInput, labels, onSaveRepoUrl]
  );

  // Auto-fetch default repo HoryzontGPX whenever the modal opens if no items loaded yet
  useEffect(() => {
    if (isOpen) {
      const targetUrl = (repoInput && repoInput.trim()) || defaultRepoUrl.trim() || DEFAULT_GITHUB_REPO_URL;
      if (!repoInput) {
        setRepoInput(targetUrl);
      }
      if (fileItems.length === 0 && !isLoadingTree) {
        handleFetchTree(false, targetUrl);
      }
    }
  }, [isOpen]); // runs on modal open

  // Inspect / preview selected file
  useEffect(() => {
    if (!inspectedFile) {
      setPreviewWaypoints(null);
      setPreviewDistanceKm(0);
      return;
    }

    let isMounted = true;
    setIsPreviewLoading(true);
    setPreviewError(null);

    fetchRawGpxFile(inspectedFile.rawUrl)
      .then((content) => {
        if (!isMounted) return;
        const waypoints = parseGpx(content);
        if (waypoints.length >= 2) {
          setPreviewWaypoints(waypoints);
          setPreviewDistanceKm(calculateRouteDistanceKm(waypoints));
        } else {
          setPreviewWaypoints(null);
          setPreviewError('Brak wystarczającej liczby punktów GPX.');
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setPreviewWaypoints(null);
        setPreviewError(err?.message || 'Błąd odczytu pliku');
      })
      .finally(() => {
        if (isMounted) setIsPreviewLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [inspectedFile]);

  // Filtered files
  const filteredFiles = useMemo(() => {
    if (!searchQuery.trim()) return fileItems;
    const q = searchQuery.toLowerCase().trim();
    return fileItems.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.title.toLowerCase().includes(q) ||
        f.folderName.toLowerCase().includes(q) ||
        f.directory.toLowerCase().includes(q)
    );
  }, [fileItems, searchQuery]);

  // Group files by directory, keeping only leaf folder name for display
  interface FolderGroup {
    groupKey: string;
    folderName: string;
    fullPath: string;
    isRoot: boolean;
    files: GithubGpxFileItem[];
  }

  const groupedFiles = useMemo(() => {
    const groups: Record<string, FolderGroup> = {};

    filteredFiles.forEach((file) => {
      const isRoot = !file.relativeDirectory || file.relativeDirectory === '.' || file.relativeDirectory === '/';
      const groupKey = isRoot ? '__root__' : (file.relativeDirectory || file.directory);

      if (!groups[groupKey]) {
        groups[groupKey] = {
          groupKey,
          folderName: isRoot ? 'Repozytorium tras' : file.folderName,
          fullPath: file.relativeDirectory || file.directory,
          isRoot,
          files: []
        };
      }
      groups[groupKey].files.push(file);
    });

    return groups;
  }, [filteredFiles]);

  const toggleFolder = (folder: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }));
  };

  const toggleSelectFile = (id: string) => {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedFileIds(new Set(filteredFiles.map((f) => f.id)));
  };

  const handleSelectNewOnly = () => {
    const newOnly = filteredFiles.filter((f) => !isFileInCollection(f)).map((f) => f.id);
    setSelectedFileIds(new Set(newOnly));
  };

  const handleDeselectAll = () => {
    setSelectedFileIds(new Set());
  };

  const handleExecuteImport = async () => {
    if (selectedFileIds.size === 0) return;

    const itemsToImport = fileItems.filter((f) => selectedFileIds.has(f.id));
    setIsImporting(true);
    setImportProgress({ current: 0, total: itemsToImport.length });

    try {
      const fetched = await batchFetchGpxFiles(itemsToImport, (current, total) => {
        setImportProgress({ current, total });
      });

      const payload: ImportedGithubRoutePayload[] = [];
      fetched.forEach(({ item, content }) => {
        const waypoints = parseGpx(content);
        if (waypoints.length >= 2) {
          payload.push({
            name: item.title,
            route: waypoints,
            distanceKm: calculateRouteDistanceKm(waypoints),
            sourceRepo: activeTarget ? `${activeTarget.owner}/${activeTarget.repo}` : '',
            sourcePath: item.path,
            gpxFileName: item.name
          });
        }
      });

      if (payload.length > 0) {
        onImportRoutes(payload);
        onClose();
      }
    } catch (err) {
      console.error('Import error:', err);
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="github-modal-title"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-150"
    >
      <div className="bg-white border border-[#eaeaea] rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#eaeaea] flex items-center justify-between bg-[#fafafa]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#171717] text-white flex items-center justify-center shrink-0">
              <GitHubIcon className="w-4 h-4" />
            </div>
            <div>
              <h2 id="github-modal-title" className="text-sm font-semibold text-[#171717]">
                {labels.githubModalTitle}
              </h2>
              <p className="text-xs text-[#666666]">{labels.githubModalSubtitle}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="iconSm"
            onClick={onClose}
            className="text-[#888888] hover:text-[#171717]"
            title={labels.btnCancel}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Repository Address Bar */}
        <div className="px-5 py-3 border-b border-[#eaeaea] bg-white flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 min-w-0">
            <FieldLabel className="sr-only">{labels.labelGithubRepoUrl}</FieldLabel>
            <div className="relative">
              <Input
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleFetchTree(false)}
                placeholder={labels.placeholderGithubRepoUrl}
                className="pl-8 text-xs font-mono"
              />
              <GitHubIcon className="w-3.5 h-3.5 text-[#888888] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {repoInput.trim() !== DEFAULT_GITHUB_REPO_URL && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setRepoInput(DEFAULT_GITHUB_REPO_URL);
                  handleFetchTree(false, DEFAULT_GITHUB_REPO_URL);
                }}
                className="text-[11px] text-[#0070f3] hover:text-[#0051b3] px-2 py-1"
                title="Przywróć wbudowane repozytorium HoryzontGPX"
              >
                HoryzontGPX
              </Button>
            )}

            <Button
              variant="primary"
              size="sm"
              onClick={() => handleFetchTree(false)}
              disabled={isLoadingTree || !repoInput.trim()}
              className="text-xs"
            >
              {isLoadingTree ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{labels.btnFetchTree}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>{labels.btnFetchTree}</span>
                </>
              )}
            </Button>

            {fileItems.length > 0 && (
              <Button
                variant="outline"
                size="iconSm"
                onClick={() => handleFetchTree(true)}
                disabled={isLoadingTree}
                title={labels.btnRefreshTree}
              >
                <RefreshCw className={cn('w-3.5 h-3.5', isLoadingTree && 'animate-spin')} />
              </Button>
            )}
          </div>
        </div>

        {/* Content Body: Split View (Tree on Left, Preview on Right) */}
        <div className="flex-1 min-h-[380px] max-h-[480px] grid grid-cols-1 md:grid-cols-12 overflow-hidden bg-[#fafafa]">
          {/* Left Column: Tree & Selection (7 cols) */}
          <div className="md:col-span-7 border-r border-[#eaeaea] flex flex-col bg-white overflow-hidden">
            {/* Filter & Quick Actions */}
            <div className="p-3 border-b border-[#eaeaea] space-y-2 bg-white">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#888888] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={labels.githubTreeSearchPlaceholder}
                  className="pl-8 py-1 text-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#888888] hover:text-[#171717]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#666666] pt-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleSelectNewOnly}
                    className="hover:text-[#0070f3] font-medium transition-colors cursor-pointer"
                  >
                    {labels.githubSelectNew}
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="hover:text-[#0070f3] font-medium transition-colors cursor-pointer"
                  >
                    {labels.githubSelectAll}
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={handleDeselectAll}
                    className="hover:text-[#0070f3] font-medium transition-colors cursor-pointer"
                  >
                    {labels.githubDeselectAll}
                  </button>
                </div>
                <span className="font-mono tabular-nums">
                  {labels.githubSelectedCount}{' '}
                  <strong className="text-[#171717]">{selectedFileIds.size}</strong> / {filteredFiles.length}
                </span>
              </div>
            </div>

            {/* Tree File List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {isLoadingTree && fileItems.length === 0 ? (
                <div className="p-8 text-center space-y-2 text-[#888888]">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#0070f3]" />
                  <p className="text-xs">{labels.githubPreviewLoading}</p>
                </div>
              ) : treeError ? (
                <div className="p-6 text-center space-y-2">
                  <AlertCircle className="w-6 h-6 text-[#ef4444] mx-auto" />
                  <p className="text-xs text-[#666666] max-w-sm mx-auto leading-relaxed">{treeError}</p>
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="p-8 text-center text-[#888888] space-y-1">
                  <FileCode className="w-6 h-6 mx-auto opacity-40" />
                  <p className="text-xs">{labels.githubErrorEmpty}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Tree Root Header: Repozytorium tras */}
                  <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#fafafa] border border-[#eaeaea] text-xs font-semibold text-[#171717]">
                    <GitHubIcon className="w-3.5 h-3.5 text-[#171717] shrink-0" />
                    <span className="truncate">Repozytorium tras</span>
                    {activeTarget && (
                      <span
                        className="text-[10px] font-mono font-normal text-[#888888] ml-auto truncate max-w-[200px]"
                        title={activeTarget.canonicalUrl}
                      >
                        {activeTarget.subpath ? activeTarget.subpath : `${activeTarget.owner}/${activeTarget.repo}`}
                      </span>
                    )}
                  </div>

                  {/* Folder Groups */}
                  <div className="space-y-1.5 divide-y divide-[#f4f4f5]">
                    {(Object.values(groupedFiles) as FolderGroup[]).map((group) => {
                      const isCollapsed = Boolean(collapsedFolders[group.groupKey]);
                      return (
                        <div key={group.groupKey} className="pt-1.5 first:pt-0 space-y-1">
                          {!group.isRoot ? (
                            <button
                              type="button"
                              onClick={() => toggleFolder(group.groupKey)}
                              className="w-full flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-[#666666] hover:text-[#171717] hover:bg-[#fafafa] rounded cursor-pointer transition-colors"
                              title={group.fullPath}
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                              )}
                              {isCollapsed ? (
                                <Folder className="w-3.5 h-3.5 shrink-0 text-[#f59e0b]" />
                              ) : (
                                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#f59e0b]" />
                              )}
                              <span className="truncate">{group.folderName}</span>
                              <span className="text-[10px] font-mono font-normal text-[#888888] ml-auto">
                                ({group.files.length})
                              </span>
                            </button>
                          ) : null}

                          {(!isCollapsed || group.isRoot) && (
                            <div className={cn('space-y-0.5', !group.isRoot && 'pl-3.5 ml-2 border-l border-[#f0f0f0]')}>
                              {group.files.map((file) => {
                                const isSelected = selectedFileIds.has(file.id);
                                const isInspected = inspectedFile?.id === file.id;
                                const inCollection = isFileInCollection(file);

                                return (
                                  <div
                                    key={file.id}
                                    onClick={() => setInspectedFile(file)}
                                    className={cn(
                                      'flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer select-none transition-colors group',
                                      isInspected
                                        ? 'bg-[#eff6ff] text-[#0070f3] font-medium'
                                        : 'hover:bg-[#fafafa] text-[#171717]'
                                    )}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => {
                                        e.stopPropagation();
                                        toggleSelectFile(file.id);
                                      }}
                                      className="rounded border-[#d4d4d8] text-[#0070f3] focus:ring-0 cursor-pointer w-3.5 h-3.5 shrink-0"
                                    />

                                    <FileCode
                                      className={cn(
                                        'w-3.5 h-3.5 shrink-0',
                                        isInspected ? 'text-[#0070f3]' : 'text-[#888888]'
                                      )}
                                    />

                                    <span className="truncate flex-1 min-w-0" title={file.path}>
                                      {file.name}
                                    </span>

                                    {inCollection && (
                                      <Badge variant="imported" className="shrink-0 text-[9px] py-0">
                                        {labels.githubInCollection}
                                      </Badge>
                                    )}

                                    <span className="text-[10px] font-mono tabular-nums text-[#888888] shrink-0">
                                      {file.sizeBytes > 0 ? `${Math.round(file.sizeBytes / 1024)} KB` : ''}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: On-demand Route Preview (5 cols) */}
          <div className="md:col-span-5 flex flex-col bg-[#fafafa] p-4 overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-[#eaeaea]">
              <span className="text-xs font-semibold text-[#171717]">{labels.githubPreviewTitle}</span>
              {inspectedFile && (
                <span className="text-[10px] font-mono text-[#888888] truncate max-w-[140px]">
                  {inspectedFile.directory || 'root'}
                </span>
              )}
            </div>

            {inspectedFile ? (
              <div className="flex-1 flex flex-col justify-between pt-3 space-y-3">
                {/* File Header & Silhouette Canvas */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#171717] truncate" title={inspectedFile.name}>
                      {inspectedFile.title}
                    </h3>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      .gpx
                    </Badge>
                  </div>

                  {/* SVG Silhouette preview */}
                  <div className="bg-white border border-[#eaeaea] rounded-xl p-3 relative h-40 flex items-center justify-center overflow-hidden shadow-xs">
                    {isPreviewLoading ? (
                      <div className="flex flex-col items-center gap-1.5 text-xs text-[#888888]">
                        <Loader2 className="w-5 h-5 animate-spin text-[#0070f3]" />
                        <span>{labels.githubPreviewLoading}</span>
                      </div>
                    ) : previewError ? (
                      <div className="text-center text-xs text-[#ef4444] px-2">{previewError}</div>
                    ) : previewWaypoints && previewWaypoints.length > 0 ? (
                      <RouteSilhouette
                        waypoints={previewWaypoints}
                        accentColor="#0070f3"
                        className="w-full h-full"
                      />
                    ) : (
                      <span className="text-xs text-[#888888]">{labels.githubPreviewEmpty}</span>
                    )}

                    {/* Branding watermark inside preview */}
                    <div className="absolute top-2 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/90 border border-[#eaeaea] text-[9px] font-medium text-[#171717] shadow-xs">
                      <GitHubIcon className="w-2.5 h-2.5" />
                      <span>GitHub</span>
                    </div>
                  </div>
                </div>

                {/* Metrics Breakdown */}
                {previewWaypoints && previewWaypoints.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <Card className="p-2.5 bg-white border border-[#eaeaea]">
                      <span className="text-[10px] text-[#888888] block">Dystans</span>
                      <span className="font-mono font-semibold text-[#171717] tabular-nums">
                        {previewDistanceKm.toFixed(2)} km
                      </span>
                    </Card>
                    <Card className="p-2.5 bg-white border border-[#eaeaea]">
                      <span className="text-[10px] text-[#888888] block">Punkty GPX</span>
                      <span className="font-mono font-semibold text-[#171717] tabular-nums">
                        {previewWaypoints.length} pkt
                      </span>
                    </Card>
                  </div>
                )}

                {/* Quick Toggle Selection for Inspected File */}
                <div className="pt-2">
                  <Button
                    variant={selectedFileIds.has(inspectedFile.id) ? 'secondary' : 'primary'}
                    size="sm"
                    className="w-full"
                    onClick={() => toggleSelectFile(inspectedFile.id)}
                  >
                    {selectedFileIds.has(inspectedFile.id) ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Zaznaczono do importu</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" />
                        <span>Zaznacz do importu</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-[#888888] space-y-2">
                <FileCode className="w-8 h-8 opacity-30" />
                <p className="text-xs leading-relaxed max-w-xs">{labels.githubPreviewEmpty}</p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#eaeaea] bg-white flex items-center justify-between gap-3">
          <div className="text-xs text-[#666666]">
            {isImporting && (
              <span className="flex items-center gap-2 font-mono">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0070f3]" />
                {labels.githubImportProgress} ({importProgress.current} / {importProgress.total})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={isImporting}>
              {labels.btnCancel}
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={handleExecuteImport}
              disabled={selectedFileIds.size === 0 || isImporting}
              className="px-4"
            >
              {isImporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{labels.githubImportProgress}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {labels.githubBtnImportSelected} ({selectedFileIds.size})
                  </span>
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GitHubImportModal;
