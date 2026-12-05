import React, { useState } from 'react';
import {
  Download,
  Pencil,
  Plus,
  Route as RouteIcon,
  Trash2,
  UserCheck
} from 'lucide-react';
import { SavedRoute, TrackerInstance } from '../types';
import RouteSilhouette from './RouteSilhouette';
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
  StatusDot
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
  onCreateTrackerWithRoute: (routeId: string) => void;
  onDownloadRouteGpx: (route: SavedRoute) => void;
  onDeleteRoute: (routeId: string) => void;
  labels: {
    routesTabTitle: string;
    routesTabSubtitle: string;
    btnDrawNewRoute: string;
    routesEmptyTitle: string;
    routesEmptyDesc: string;
    ctxAssignToTracker: string;
    ctxCreateTrackerWithRoute: string;
    ctxRightClickHint: string;
    btnEditRoute: string;
    btnDownloadGpx: string;
    btnDeleteRoute: string;
    shapeFreehand: string;
    shapePolyline: string;
    shapeEllipse: string;
    shapeRoad: string;
    shapeMixed: string;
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
  onCreateTrackerWithRoute,
  onDownloadRouteGpx,
  onDeleteRoute,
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
      default:
        return labels.shapeMixed;
    }
  };

  const handleCardContextMenu = (e: React.MouseEvent, routeId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 240;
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
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>{labels.routesTabTitle}</CardTitle>
          <CardDescription className="mt-0.5">{labels.routesTabSubtitle}</CardDescription>
        </div>
        <Button variant="primary" size="sm" onClick={() => onStartDrawing(selectedTrackerUid)}>
          <Plus className="w-3.5 h-3.5" />
          <span>{labels.btnDrawNewRoute}</span>
        </Button>
      </CardHeader>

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
          <Button variant="primary" size="md" onClick={() => onStartDrawing(selectedTrackerUid)}>
            <Pencil className="w-3.5 h-3.5" />
            <span>{labels.btnDrawNewRoute}</span>
          </Button>
        </Card>
      ) : (
        <div className="space-y-2.5">
          <div className="text-[11px] text-[#888888] flex items-center justify-between px-0.5">
            <span>{labels.ctxRightClickHint}</span>
            <span className="font-mono tabular-nums">{savedRoutes.length}</span>
          </div>

          {savedRoutes.map((route) => {
            const assignedTracker = trackers.find(t => t.savedRouteId === route.id);
            const accent = assignedTracker?.color || '#171717';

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
                  <Badge variant="outline" className="absolute top-2 right-2">
                    {shapeLabel(route.shapeType)}
                  </Badge>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditRoute(route);
                    }}
                    className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-white/95 shadow-sm"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>{labels.btnEditRoute}</span>
                  </Button>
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

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#f4f4f5]">
                    {selectedTracker ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => onAssignRouteToTracker(route.id, selectedTracker.uid)}
                        className="px-2.5 truncate max-w-[180px]"
                        title={`${labels.ctxAssignToTracker}: ${selectedTracker.name || selectedTracker.id}`}
                      >
                        <StatusDot color={selectedTracker.color} className="w-2 h-2" />
                        <span className="truncate">{selectedTracker.name || selectedTracker.id}</span>
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={(e) => handleCardContextMenu(e, route.id)}
                        className="px-2.5 text-[#666666] hover:text-[#171717]"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>{labels.ctxAssignToTracker}</span>
                      </Button>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="iconSm"
                        onClick={() => onEditRoute(route)}
                        title={labels.btnEditRoute}
                        aria-label={labels.btnEditRoute}
                        className="border border-transparent hover:border-[#eaeaea] hover:bg-[#fafafa]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="iconSm"
                        onClick={() => onDownloadRouteGpx(route)}
                        title={labels.btnDownloadGpx}
                        className="border border-transparent hover:border-[#eaeaea] hover:bg-[#fafafa]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="dangerGhost"
                        size="iconSm"
                        onClick={() => onDeleteRoute(route.id)}
                        title={labels.btnDeleteRoute}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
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
        className="w-60"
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
          <span className="flex items-center gap-2 min-w-0 text-[#0070f3]">
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="font-medium truncate">{labels.ctxCreateTrackerWithRoute}</span>
          </span>
          <span className="text-[10px] font-mono text-[#888888] shrink-0">
            {trackers.length}/10
          </span>
        </ContextMenuItem>
        {trackers.length > 0 && <ContextMenuSeparator />}
        {trackers.map((tracker) => (
          <ContextMenuItem
            key={tracker.uid}
            onClick={() => {
              if (contextMenu) {
                onAssignRouteToTracker(contextMenu.routeId, tracker.uid);
                setContextMenu(null);
              }
            }}
          >
            <span className="flex items-center gap-2 min-w-0">
              <StatusDot color={tracker.color} />
              <span className="font-medium text-[#171717] truncate">
                {tracker.name || tracker.id}
              </span>
            </span>
            <span className="text-[10px] font-mono text-[#888888] shrink-0 truncate max-w-[76px]">
              {tracker.id}
            </span>
          </ContextMenuItem>
        ))}
      </ContextMenu>
    </div>
  );
};

export default RoutesCollectionTab;
