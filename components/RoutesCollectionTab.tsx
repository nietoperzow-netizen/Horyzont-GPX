import React, { useEffect, useState } from 'react';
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

interface RoutesCollectionTabProps {
  savedRoutes: SavedRoute[];
  trackers: TrackerInstance[];
  selectedTrackerUid: string | null;
  onStartDrawing: (targetTrackerUid: string | null) => void;
  onRenameRoute: (routeId: string, newName: string) => void;
  onAssignRouteToTracker: (routeId: string, trackerUid: string) => void;
  onDownloadRouteGpx: (route: SavedRoute) => void;
  onDeleteRoute: (routeId: string) => void;
  labels: {
    routesTabTitle: string;
    routesTabSubtitle: string;
    btnDrawNewRoute: string;
    routesEmptyTitle: string;
    routesEmptyDesc: string;
    ctxAssignToTracker: string;
    ctxRightClickHint: string;
    btnDownloadGpx: string;
    btnDeleteRoute: string;
    shapeFreehand: string;
    shapePolyline: string;
    shapeEllipse: string;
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
  onStartDrawing,
  onRenameRoute,
  onAssignRouteToTracker,
  onDownloadRouteGpx,
  onDeleteRoute,
  labels
}) => {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    window.addEventListener('click', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const shapeLabel = (shape: SavedRoute['shapeType']) => {
    switch (shape) {
      case 'freehand':
        return labels.shapeFreehand;
      case 'polyline':
        return labels.shapePolyline;
      case 'ellipse':
        return labels.shapeEllipse;
      default:
        return labels.shapeMixed;
    }
  };

  const handleCardContextMenu = (e: React.MouseEvent, routeId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 228;
    const menuHeight = Math.min(320, 48 + trackers.length * 40);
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
      <div className="flex justify-between items-center gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#171717] tracking-tight">
            {labels.routesTabTitle}
          </h2>
          <p className="text-xs text-[#666666] mt-0.5">{labels.routesTabSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => onStartDrawing(selectedTrackerUid)}
          className="flex items-center gap-1.5 bg-[#171717] hover:bg-[#2e2e2e] text-white px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{labels.btnDrawNewRoute}</span>
        </button>
      </div>

      {/* Empty State */}
      {savedRoutes.length === 0 ? (
        <div className="bg-white border border-dashed border-[#d4d4d8] rounded-xl p-6 text-center space-y-3">
          <div className="w-10 h-10 rounded-lg bg-[#fafafa] border border-[#eaeaea] flex items-center justify-center mx-auto text-[#666666]">
            <RouteIcon className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-xs font-semibold text-[#171717]">{labels.routesEmptyTitle}</h3>
            <p className="text-xs text-[#666666] leading-relaxed">{labels.routesEmptyDesc}</p>
          </div>
          <button
            type="button"
            onClick={() => onStartDrawing(selectedTrackerUid)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#171717] hover:bg-[#2e2e2e] text-white rounded-md text-xs font-medium transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{labels.btnDrawNewRoute}</span>
          </button>
        </div>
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
              <div
                key={route.id}
                onContextMenu={(e) => handleCardContextMenu(e, route.id)}
                className="bg-white border border-[#eaeaea] hover:border-[#d4d4d8] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors group"
              >
                {/* Track Silhouette SVG Canvas */}
                <div className="bg-[#fafafa] border-b border-[#eaeaea] px-3 py-2 relative">
                  <RouteSilhouette waypoints={route.route} accentColor={accent} />
                  <span className="absolute top-2 right-2 text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/90 border border-[#eaeaea] text-[#666666]">
                    {shapeLabel(route.shapeType)}
                  </span>
                </div>

                {/* Card Footer: Inline Name, Metrics, Actions */}
                <div className="p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={route.name}
                      onChange={(e) => onRenameRoute(route.id, e.target.value)}
                      className="flex-1 min-w-0 bg-transparent hover:bg-[#fafafa] focus:bg-white border border-transparent focus:border-[#171717] rounded px-1.5 py-1 -ml-1.5 text-xs font-semibold text-[#171717] outline-none transition-colors"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-[#666666] whitespace-nowrap shrink-0">
                      {route.route.length} pkt · {route.distanceKm.toFixed(2)} km
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#f4f4f5]">
                    {selectedTracker ? (
                      <button
                        type="button"
                        onClick={() => onAssignRouteToTracker(route.id, selectedTracker.uid)}
                        className="px-2.5 py-1 rounded-md bg-[#fafafa] hover:bg-[#f4f4f5] border border-[#eaeaea] text-[11px] font-medium text-[#171717] flex items-center gap-1.5 transition-colors truncate max-w-[200px]"
                        title={`${labels.ctxAssignToTracker}: ${selectedTracker.name || selectedTracker.id}`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: selectedTracker.color }}
                        />
                        <span className="truncate">{selectedTracker.name || selectedTracker.id}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleCardContextMenu(e, route.id)}
                        className="px-2.5 py-1 rounded-md bg-[#fafafa] hover:bg-[#f4f4f5] border border-[#eaeaea] text-[11px] font-medium text-[#666666] hover:text-[#171717] flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>{labels.ctxAssignToTracker}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onDownloadRouteGpx(route)}
                        title={labels.btnDownloadGpx}
                        className="p-1.5 rounded-md text-[#666666] hover:text-[#171717] hover:bg-[#fafafa] border border-transparent hover:border-[#eaeaea] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRoute(route.id)}
                        title={labels.btnDeleteRoute}
                        className="p-1.5 rounded-md text-[#888888] hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Right-Click Context Menu for Tracker Assignment */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[4500] w-56 bg-white border border-[#eaeaea] rounded-lg shadow-[0_12px_32px_rgba(0,0,0,0.16)] py-1.5 text-xs"
        >
          <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#888888] border-b border-[#f4f4f5]">
            {labels.ctxAssignToTracker}
          </div>
          <div className="max-h-60 overflow-y-auto py-1">
            {trackers.map((tracker) => (
              <button
                key={tracker.uid}
                type="button"
                onClick={() => {
                  onAssignRouteToTracker(contextMenu.routeId, tracker.uid);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-[#fafafa] flex items-center justify-between gap-2 transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: tracker.color }}
                  />
                  <span className="font-medium text-[#171717] truncate">
                    {tracker.name || tracker.id}
                  </span>
                </span>
                <span className="text-[10px] font-mono text-[#888888] shrink-0 truncate max-w-[76px]">
                  {tracker.id}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default RoutesCollectionTab;
