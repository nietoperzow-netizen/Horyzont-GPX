import React from 'react';
import { Repeat } from 'lucide-react';
import { LogEntry } from '../types';
import { StatusDot, UI_TOKENS, cn } from './ui';

interface MapHudOverlayProps {
  anyRunning: boolean;
  runningCount: number;
  totalTrackers: number;
  isLooping: boolean;
  logs: LogEntry[];
  labels: {
    hudActiveObjects: string;
    hudTransmitting: string;
    hudIdle: string;
    loopTitle: string;
    on: string;
    off: string;
  };
}

export const MapHudOverlay: React.FC<MapHudOverlayProps> = ({
  anyRunning,
  runningCount,
  totalTrackers,
  isLooping,
  logs,
  labels
}) => {
  return (
    <div
      id="tour-status-panel"
      className={cn(
        'absolute top-4 right-4 flex flex-col gap-2 items-end pointer-events-none w-[292px]',
        UI_TOKENS.zIndex.mapHud
      )}
    >
      <div
        className={cn(
          'w-full bg-white/95 backdrop-blur-md border border-[#eaeaea] px-3.5 py-2.5 rounded-lg flex items-center justify-between gap-3 pointer-events-auto',
          UI_TOKENS.elevation.floatingPanel
        )}
      >
        <div className="flex flex-col gap-0.5 flex-1 min-w-0">
          <div className="text-[10px] text-[#888888] uppercase tracking-wider font-medium whitespace-nowrap">
            {labels.hudActiveObjects}
          </div>
          <div className="flex items-center gap-2">
            <StatusDot active={anyRunning} />
            <span className="inline-flex items-center text-xs font-mono tabular-nums font-semibold text-[#171717] whitespace-nowrap shrink-0">
              <span className="inline-block w-[2ch] text-right">{runningCount}</span>
              <span className="inline-block w-[1.5ch] text-center text-[#888888]">/</span>
              <span className="inline-block w-[2ch] text-left">{totalTrackers}</span>
            </span>
            <span className="text-xs text-[#666666] whitespace-nowrap w-[68px] shrink-0">
              {anyRunning ? labels.hudTransmitting : labels.hudIdle}
            </span>
          </div>
        </div>
        <div className="w-px h-7 bg-[#eaeaea] shrink-0" />
        <div className="flex flex-col gap-0.5 w-[78px] shrink-0">
          <div className="text-[10px] text-[#888888] uppercase tracking-wider font-medium whitespace-nowrap">
            {labels.loopTitle}
          </div>
          <div className="flex items-center gap-1.5">
            <Repeat className={cn('w-3 h-3 shrink-0', isLooping ? 'text-[#0070f3]' : 'text-[#a1a1aa]')} />
            <span className="text-xs font-medium text-[#171717] whitespace-nowrap">
              {isLooping ? labels.on : labels.off}
            </span>
          </div>
        </div>
      </div>

      {/* HUD Logs */}
      <div className="w-full flex flex-col items-end gap-1.5 font-mono">
        {logs.slice(0, 4).map((log, index) => (
          <div
            key={log.id}
            style={{ opacity: Math.max(0.45, 1 - index * 0.16) }}
            className={cn(
              'bg-white/92 backdrop-blur-sm border border-[#eaeaea] px-2.5 py-1 rounded-md shadow-sm text-[11px] font-medium text-right max-w-full truncate',
              log.type === 'error'
                ? 'text-red-600'
                : log.type === 'success'
                  ? 'text-emerald-700'
                  : 'text-[#666666]'
            )}
          >
            {log.message}
          </div>
        ))}
      </div>
    </div>
  );
};

interface DrawingTargetBannerProps {
  color: string;
  targetName: string | null;
  editingRouteName?: string | null;
  labels: {
    drawModeBannerTarget: string;
    drawModeBannerCollection: string;
    drawModeBannerEdit: string;
  };
}

export const DrawingTargetBanner: React.FC<DrawingTargetBannerProps> = ({
  color,
  targetName,
  editingRouteName,
  labels
}) => (
  <div
    className={cn(
      'absolute top-4 left-14 bg-white/95 backdrop-blur-md border border-[#eaeaea] rounded-lg px-3 py-1.5 flex items-center gap-2 text-xs pointer-events-none',
      UI_TOKENS.zIndex.drawingBanner,
      UI_TOKENS.elevation.floatingPanel
    )}
  >
    <StatusDot color={color} />
    {editingRouteName ? (
      <>
        <span className="text-[#666666]">{labels.drawModeBannerEdit}</span>
        <span className="font-semibold text-[#171717]">{editingRouteName}</span>
      </>
    ) : targetName ? (
      <>
        <span className="text-[#666666]">{labels.drawModeBannerTarget}</span>
        <span className="font-semibold text-[#171717]">{targetName}</span>
      </>
    ) : (
      <span className="font-medium text-[#171717]">{labels.drawModeBannerCollection}</span>
    )}
  </div>
);
