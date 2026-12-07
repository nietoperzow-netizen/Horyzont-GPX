import React, { useState } from 'react';
import {
  Bike,
  Car,
  Check,
  Download,
  FileCode,
  Footprints,
  Pencil,
  Plus,
  Route as RouteIcon,
  Trash2,
  Upload,
  UserCheck
} from 'lucide-react';
import { DrawingSegment, RoadProfile, SavedRoute, TrackerInstance } from '../types';
import RouteSilhouette from './RouteSilhouette';
import { GitHubIcon } from './GitHubImportModal';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  Input,
  StatusDot,
  cn
} from './ui';

interface RoutesCollectionTabProps {
  savedRoutes: SavedRoute[];
  trackers: TrackerInstance[];
  selectedTrackerUid: string | null;
  canCreateTracker: boolean;
  onStartDrawing: (targetTrackerUid: string | null) => void;
  onEditRoute: (route: SavedRoute) => void;
  onRenameRoute: (routeId: string, newName: string) => void;
  onAssignRouteToTracker: (routeId: string, trackerUid: string) => void;
  onUnassignRouteFromTracker: (trackerUid: string) => void;
  onCreateTrackerWithRoute: (routeId: string) => void;
  onDownloadRouteGpx: (route: SavedRoute) => void;
  onDeleteRoute: (routeId: string) => void;
  onOpenGithubImport?: () => void;
  onUploadGpxFile?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  labels: {
    routesTabTitle: string;
    routesTabSubtitle: string;
    btnDrawNewRoute: string;
    btnImportGithub?: string;
    btnImportGpxFile?: string;
    routesEmptyTitle: string;
    routesEmptyDesc: string;
    ctxAssignToTracker: string;
    ctxCreateTrackerWithRoute: string;
    ctxUnassignFromTracker?: string;
    ctxRightClickHint: string;
    btnEditRoute: string;
    btnDownloadGpx: string;
    btnDeleteRoute: string;
    shapeFreehand: string;
    shapePolyline: string;
    shapeEllipse: string;
    shapeRoad: string;
    shapeMixed: string;
    shapeImported?: string;
    roadProfileCar?: string;
    roadProfileBike?: string;
    roadProfileFoot?: string;
    githubOriginLabel?: string;
    localFileOriginLabel?: string;
  };
}

interface ContextMenuState {
  routeId: string;
  x: number;
  y: number;
}

const RoutesCollectionTab: React.FC<RoutesCollectionTabProps> = ({
  savedRoutes,
  trackers,
  selectedTrackerUid,
  canCreateTracker,
  onStartDrawing,
  onEditRoute,
  onRenameRoute,
  onAssignRouteToTracker,
  onUnassignRouteFromTracker,
  onCreateTrackerWithRoute,
  onDownloadRouteGpx,
  onDeleteRoute,
  onOpenGithubImport,
  onUploadGpxFile,
  labels
}) => {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const shapeLabel = (shape: SavedRoute['shapeType']) => {
    switch (shape) {
      case 'freehand':
        return labels.shapeFreehand;
      case 'polyline':
        return labels.shapePolyline;
      case 'ellipse':
        return labels.shapeEllipse;
      case 'road':
        return labels.shapeRoad;
      case 'imported':
        return labels.shapeImported || 'Wczytana';
      default:
        return labels.shapeMixed;
    }
  };

  const handleCardContextMenu = (e: React.MouseEvent, routeId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 288;
    const menuHeight = Math.min(380, 140 + trackers.length * 40);
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({
      routeId,
      x: Math.max(12, x),
      y: Math.max(12, y)
    });
  };

  const selectedTracker = trackers.find(t => t.uid === selectedTrackerUid) || null;

  return (
    <div className="space-y-3.5 relative">
      {/* Header */}
      <Card className="p-3.5 space-y-3">
        <div>
          <CardTitle className="whitespace-nowrap">{labels.routesTabTitle}</CardTitle>
          <CardDescription className="mt-0.5">{labels.routesTabSubtitle}</CardDescription>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap pt-2.5 border-t border-[#f0f0f0]">
          {onOpenGithubImport && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenGithubImport}
              className="px-2.5"
              title={labels.btnImportGithub || 'Importuj z GitHub'}
            >
              <GitHubIcon className="w-3.5 h-3.5" />
              <span>{labels.btnImportGithub || 'Z GitHuba'}</span>
            </Button>
          )}

          {onUploadGpxFile && (
            <label
              title={labels.btnImportGpxFile || 'Wgraj plik .gpx'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#eaeaea] bg-white hover:bg-[#fafafa] text-[#171717] cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#666666]" />
              <span>{labels.btnImportGpxFile || 'Wgraj .gpx'}</span>
              <input
                type="file"
                accept=".gpx"
                onChange={onUploadGpxFile}
                className="sr-only"
              />
            </label>
          )}

          <Button variant="primary" size="sm" onClick={() => onStartDrawing(selectedTrackerUid)} className="ml-auto">
            <Plus className="w-3.5 h-3.5" />
            <span>{labels.btnDrawNewRoute}</span>
          </Button>
        </div>
      </Card>

      {/* Empty State */}
      {savedRoutes.length === 0 ? (
        <Card dashed className="rounded-xl p-6 text-center space-y-3">
          <div className="w-10 h-10 rounded-lg bg-[#fafafa] border border-[#eaeaea] flex items-center justify-center mx-auto text-[#666666]">
            <RouteIcon className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-xs font-semibold text-[#171717]">{labels.routesEmptyTitle}</h3>
            <p className="text-xs text-[#666666] leading-relaxed">{labels.routesEmptyDesc}</p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
            {onOpenGithubImport && (
              <Button variant="secondary" size="md" onClick={onOpenGithubImport}>
                <GitHubIcon className="w-3.5 h-3.5" />
                <span>{labels.btnImportGithub || 'Z GitHuba'}</span>
              </Button>
            )}
            <Button variant="primary" size="md" onClick={() => onStartDrawing(selectedTrackerUid)}>
              <Pencil className="w-3.5 h-3.5" />
              <span>{labels.btnDrawNewRoute}</span>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-2.5">
          <div className="text-[11px] text-[#888888] flex items-center justify-between px-0.5">
            <span>{labels.ctxRightClickHint}</span>
            <span className="font-mono tabular-nums">{savedRoutes.length}</span>
          </div>

          {savedRoutes.map((route) => {
            const assignedTrackers = trackers.filter(t => t.savedRouteId === route.id);
            const accent = assignedTrackers[0]?.color || '#171717';
            const isImported =
              route.shapeType === 'imported' ||
              route.sourceOrigin === 'github' ||
              route.sourceOrigin === 'local_file';

            return (
              <Card
                key={route.id}
                onContextMenu={(e) => handleCardContextMenu(e, route.id)}
                className="hover:border-[#d4d4d8] overflow-hidden group"
              >
                {/* Track Silhouette SVG Canvas */}
                <div
                  onDoubleClick={() => onEditRoute(route)}
                  title={labels.btnEditRoute}
                  className="bg-[#fafafa] border-b border-[#eaeaea] px-3 py-2 relative cursor-pointer"
                >
                  <RouteSilhouette waypoints={route.route} accentColor={accent} />

                  {/* Top-Left Origin Badge: GitHub Logo + "GitHub" or Local File */}
                  {route.sourceOrigin === 'github' ? (
                    <div
                      className="absolute top-2 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/95 border border-[#eaeaea] text-[10px] font-medium text-[#171717] shadow-xs"
                      title={route.sourceRepo ? `${route.sourceRepo}/${route.sourcePath || ''}` : 'GitHub'}
                    >
                      <GitHubIcon className="w-3 h-3 text-[#171717]" />
                      <span>{labels.githubOriginLabel || 'GitHub'}</span>
                    </div>
                  ) : route.sourceOrigin === 'local_file' ? (
                    <div
                      className="absolute top-2 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/95 border border-[#eaeaea] text-[10px] font-medium text-[#666666] shadow-xs"
                      title={route.gpxFileName || 'Plik .gpx'}
                    >
                      <FileCode className="w-3 h-3 text-[#888888]" />
                      <span className="truncate max-w-[110px]">
                        {route.gpxFileName || labels.localFileOriginLabel || 'Plik .gpx'}
                      </span>
                    </div>
                  ) : null}

                  {/* Top-Right Shape / Type Badge */}
                  {isImported ? (
                    <Badge variant="imported" className="absolute top-2 right-2">
                      {labels.shapeImported || 'Wczytana'}
                    </Badge>
                  ) : route.shapeType === 'road' ? (
                    (() => {
                      const roadSegs = (route.segments || []).filter(
                        (seg): seg is Extract<DrawingSegment, { type: 'road' }> => seg.type === 'road'
                      );
                      const profiles: RoadProfile[] =
                        roadSegs.length > 0
                          ? Array.from(new Set(roadSegs.map((s) => s.profile)))
                          : ['car'];
                      const profileTitle = profiles
                        .map((p) =>
                          p === 'bike'
                            ? labels.roadProfileBike || 'Rower'
                            : p === 'foot'
                              ? labels.roadProfileFoot || 'Pieszy'
                              : labels.roadProfileCar || 'Samochód'
                        )
                        .join(' · ');

                      return (
                        <span
                          className="absolute top-2 right-2 inline-flex items-center gap-1.5 text-[#c8c8ce]"
                          title={profileTitle}
                          aria-label={profileTitle}
                        >
                          {profiles.map((p) =>
                            p === 'bike' ? (
                              <Bike key={p} className="w-10 h-10" strokeWidth={1.75} />
                            ) : p === 'foot' ? (
                              <Footprints key={p} className="w-10 h-10" strokeWidth={1.75} />
                            ) : (
                              <Car key={p} className="w-10 h-10" strokeWidth={1.75} />
                            )
                          )}
                        </span>
                      );
                    })()
                  ) : route.shapeType === 'freehand' ? (
                    <span
                      className="absolute top-2 right-2 inline-flex items-center text-[#c8c8ce]"
                      title={labels.shapeFreehand}
                      aria-label={labels.shapeFreehand}
                    >
                      <Pencil className="w-8 h-8" strokeWidth={1.75} />
                    </span>
                  ) : (
                    <Badge variant="outline" className="absolute top-2 right-2">
                      {shapeLabel(route.shapeType)}
                    </Badge>
                  )}

                  <div
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="absolute bottom-2 right-2 flex items-center gap-0.5 rounded-md bg-white/95 border border-[#eaeaea] p-0.5 shadow-xs"
                  >
                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditRoute(route);
                      }}
                      title={labels.btnEditRoute}
                      aria-label={labels.btnEditRoute}
                      className="hover:bg-[#fafafa]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDownloadRouteGpx(route);
                      }}
                      title={labels.btnDownloadGpx}
                      aria-label={labels.btnDownloadGpx}
                      className="hover:bg-[#fafafa]"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="dangerGhost"
                      size="iconSm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteRoute(route.id);
                      }}
                      title={labels.btnDeleteRoute}
                      aria-label={labels.btnDeleteRoute}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Card Footer: Inline Name, Metrics, Actions */}
                <div className="p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Input
                      type="text"
                      value={route.name}
                      onChange={(e) => onRenameRoute(route.id, e.target.value)}
                      variant="inlineGhost"
                      className="flex-1 min-w-0 px-1.5 py-1 -ml-1.5 font-semibold"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-[#666666] whitespace-nowrap shrink-0">
                      {route.route.length} pkt · {route.distanceKm.toFixed(2)} km
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-[#f4f4f5]">
                    {assignedTrackers.length > 0 ? (
                      assignedTrackers.map((assigned) => (
                        <button
                          key={assigned.uid}
                          type="button"
                          onClick={(e) => handleCardContextMenu(e, route.id)}
                          title={`${labels.ctxAssignToTracker}: ${assigned.name || assigned.id}`}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[#eaeaea] bg-[#fafafa] hover:border-[#d4d4d8] hover:bg-white text-[11px] font-medium text-[#171717] transition-colors cursor-pointer max-w-full"
                        >
                          <StatusDot color={assigned.color} className="w-2 h-2 shrink-0" />
                          <span className="truncate max-w-[140px]">
                            {assigned.name || assigned.id}
                          </span>
                        </button>
                      ))
                    ) : selectedTracker ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => onAssignRouteToTracker(route.id, selectedTracker.uid)}
                        className="px-2.5 truncate max-w-[190px] text-[#666666] hover:text-[#171717]"
                        title={`${labels.ctxAssignToTracker}: ${selectedTracker.name || selectedTracker.id}`}
                      >
                        <UserCheck className="w-3 h-3 shrink-0" />
                        <span className="truncate">{selectedTracker.name || selectedTracker.id}</span>
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={(e) => handleCardContextMenu(e, route.id)}
                        className="px-2.5 text-[#666666] hover:text-[#171717]"
                      >
                        <UserCheck className="w-3 h-3 shrink-0" />
                        <span>{labels.ctxAssignToTracker}</span>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Right-Click Context Menu for Tracker Assignment */}
      <ContextMenu
        open={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        title={labels.ctxAssignToTracker}
        onClose={() => setContextMenu(null)}
        className="w-72"
      >
        <ContextMenuItem
          onClick={() => {
            if (contextMenu) {
              const targetRoute = savedRoutes.find((r) => r.id === contextMenu.routeId);
              if (targetRoute) {
                onEditRoute(targetRoute);
              }
              setContextMenu(null);
            }
          }}
        >
          <span className="flex items-center gap-2 min-w-0 text-[#171717]">
            <Pencil className="w-3.5 h-3.5 shrink-0 text-[#666666]" />
            <span className="font-medium truncate">{labels.btnEditRoute}</span>
          </span>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!canCreateTracker}
          onClick={() => {
            if (contextMenu) {
              onCreateTrackerWithRoute(contextMenu.routeId);
              setContextMenu(null);
            }
          }}
        >
          <span className="flex items-center gap-2 text-[#0070f3]">
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="font-medium whitespace-nowrap">{labels.ctxCreateTrackerWithRoute}</span>
          </span>
          <span className="text-[10px] font-mono text-[#888888] shrink-0">
            {trackers.length}/10
          </span>
        </ContextMenuItem>
        {trackers.length > 0 && <ContextMenuSeparator />}
        {trackers.map((tracker) => {
          const isAssigned = Boolean(contextMenu && tracker.savedRouteId === contextMenu.routeId);
          return (
            <div
              key={tracker.uid}
              className="flex items-center hover:bg-[#fafafa] transition-colors"
            >
              <button
                type="button"
                onClick={() => {
                  if (contextMenu) {
                    onAssignRouteToTracker(contextMenu.routeId, tracker.uid);
                    setContextMenu(null);
                  }
                }}
                className="flex-1 min-w-0 px-3 py-1.5 text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <StatusDot color={tracker.color} />
                  <span className={cn('font-medium truncate', isAssigned ? 'text-[#0070f3]' : 'text-[#171717]')}>
                    {tracker.name || tracker.id}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {isAssigned && <Check className="w-3 h-3 text-[#0070f3]" />}
                  <span className="text-[10px] font-mono text-[#888888] truncate max-w-[76px]">
                    {tracker.id}
                  </span>
                </span>
              </button>
              {isAssigned && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnassignRouteFromTracker(tracker.uid);
                    setContextMenu(null);
                  }}
                  title={labels.ctxUnassignFromTracker || 'Odepnij trasę od trackera'}
                  aria-label={labels.ctxUnassignFromTracker || 'Odepnij trasę od trackera'}
                  className="mr-2 p-1 rounded text-[#ef4444] hover:text-[#dc2626] hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </ContextMenu>
    </div>
  );
};

export default RoutesCollectionTab;
