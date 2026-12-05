import React from 'react';
import {
  MousePointer2,
  Pencil,
  Spline,
  Circle,
  Undo2,
  Trash2,
  Check,
  X,
  Magnet
} from 'lucide-react';
import { DrawingTool } from '../types';

interface DrawingToolbarProps {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  densityLevel: number;
  onChangeDensity: (level: number) => void;
  spacingMeters: number;
  pointCount: number;
  distanceKm: number;
  canUndo: boolean;
  canSave: boolean;
  onUndo: () => void;
  onClear: () => void;
  onSave: () => void;
  onClose: () => void;
  ellipseDimensions: { widthMeters: number; heightMeters: number } | null;
  onUpdateEllipseDimensions?: (widthMeters: number, heightMeters: number) => void;
  labels: {
    toolCursor: string;
    toolFreehand: string;
    toolPolyline: string;
    toolEllipse: string;
    toolUndo: string;
    toolClear: string;
    btnSaveRoute: string;
    btnCloseDraw: string;
    labelGpxDensity: string;
    labelDensitySpacing: string;
    labelEllipseWidth: string;
    labelEllipseLength: string;
    snapActiveHint: string;
  };
}

const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  onSelectTool,
  densityLevel,
  onChangeDensity,
  spacingMeters,
  pointCount,
  distanceKm,
  canUndo,
  canSave,
  onUndo,
  onClear,
  onSave,
  onClose,
  ellipseDimensions,
  onUpdateEllipseDimensions,
  labels
}) => {
  const tools: Array<{ id: DrawingTool; icon: React.ReactNode; title: string }> = [
    { id: 'cursor', icon: <MousePointer2 className="w-4 h-4" />, title: labels.toolCursor },
    { id: 'freehand', icon: <Pencil className="w-4 h-4" />, title: labels.toolFreehand },
    { id: 'polyline', icon: <Spline className="w-4 h-4" />, title: labels.toolPolyline },
    { id: 'ellipse', icon: <Circle className="w-4 h-4" />, title: labels.toolEllipse }
  ];

  return (
    <div
      className="absolute bottom-5 left-1/2 -translate-x-1/2 z-[1200] flex flex-col items-center gap-2 max-w-[calc(100%-1.5rem)] pointer-events-none"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {/* Top Parallel Bar: GPX Density Slider + Live Metrics + Ellipse Width/Length Controls */}
      <div className="pointer-events-auto bg-white/95 backdrop-blur-md border border-[#eaeaea] rounded-xl px-3.5 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.1)] flex flex-wrap items-center justify-center gap-3 w-full sm:w-auto">
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-medium text-[#666666] whitespace-nowrap">
            {labels.labelGpxDensity}
          </span>
          <input
            type="range"
            min={1}
            max={100}
            value={densityLevel}
            onChange={(e) => onChangeDensity(Number(e.target.value))}
            className="w-28 sm:w-36 h-1.5 bg-[#e4e4e7] rounded-full appearance-none cursor-pointer accent-[#171717]"
            aria-label={labels.labelGpxDensity}
          />
          <span className="text-[11px] font-mono tabular-nums text-[#171717] whitespace-nowrap">
            {labels.labelDensitySpacing} {spacingMeters} m
          </span>
        </div>

        <div className="w-px h-4 bg-[#eaeaea] hidden sm:block" />

        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
          <span className="px-1.5 py-0.5 bg-[#fafafa] border border-[#eaeaea] rounded text-[#171717] font-semibold">
            {pointCount} pkt
          </span>
          <span className="text-[#666666]">
            {distanceKm.toFixed(2)} km
          </span>
        </div>

        {ellipseDimensions && onUpdateEllipseDimensions && (
          <>
            <div className="w-px h-4 bg-[#eaeaea] hidden sm:block" />
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[11px] text-[#666666]">
                <span>{labels.labelEllipseWidth}</span>
                <input
                  type="number"
                  min={10}
                  step={20}
                  value={ellipseDimensions.widthMeters}
                  onChange={(e) => {
                    const nextW = Math.max(10, Number(e.target.value) || 10);
                    onUpdateEllipseDimensions(nextW, ellipseDimensions.heightMeters);
                  }}
                  className="w-16 bg-[#fafafa] border border-[#eaeaea] focus:border-[#171717] rounded px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-[#171717] outline-none"
                />
                <span className="text-[10px] font-mono text-[#888888]">m</span>
              </label>
              <label className="flex items-center gap-1 text-[11px] text-[#666666]">
                <span>{labels.labelEllipseLength}</span>
                <input
                  type="number"
                  min={10}
                  step={20}
                  value={ellipseDimensions.heightMeters}
                  onChange={(e) => {
                    const nextH = Math.max(10, Number(e.target.value) || 10);
                    onUpdateEllipseDimensions(ellipseDimensions.widthMeters, nextH);
                  }}
                  className="w-16 bg-[#fafafa] border border-[#eaeaea] focus:border-[#171717] rounded px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-[#171717] outline-none"
                />
                <span className="text-[10px] font-mono text-[#888888]">m</span>
              </label>
            </div>
          </>
        )}
      </div>

      {/* Bottom Main Tool Bar */}
      <div className="pointer-events-auto bg-white/95 backdrop-blur-md border border-[#eaeaea] rounded-xl p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.14)] flex flex-wrap items-center justify-center gap-1">
        {tools.map((tool) => {
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              title={tool.title}
              aria-label={tool.title}
              className={`h-9 w-9 rounded-lg flex items-center justify-center transition-colors ${
                isActive
                  ? 'bg-[#171717] text-white shadow-sm'
                  : 'text-[#666666] hover:text-[#171717] hover:bg-[#f4f4f5]'
              }`}
            >
              {tool.icon}
            </button>
          );
        })}

        <div className="w-px h-5 bg-[#eaeaea] mx-1" />

        <div
          className="h-9 px-2 rounded-lg flex items-center gap-1 text-[11px] text-[#0070f3] bg-[#eff6ff] border border-[#dbeafe]"
          title={labels.snapActiveHint}
        >
          <Magnet className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden md:inline font-medium">Snap</span>
        </div>

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title={labels.toolUndo}
          aria-label={labels.toolUndo}
          className="h-9 w-9 rounded-lg flex items-center justify-center text-[#666666] hover:text-[#171717] hover:bg-[#f4f4f5] disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onClear}
          disabled={!canUndo}
          title={labels.toolClear}
          aria-label={labels.toolClear}
          className="h-9 w-9 rounded-lg flex items-center justify-center text-[#666666] hover:text-red-600 hover:bg-red-50 disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-[#eaeaea] mx-1" />

        <button
          type="button"
          onClick={onSave}
          disabled={!canSave}
          className="h-9 px-3 rounded-lg bg-[#171717] hover:bg-[#2e2e2e] disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{labels.btnSaveRoute}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          title={labels.btnCloseDraw}
          aria-label={labels.btnCloseDraw}
          className="h-9 w-9 rounded-lg flex items-center justify-center text-[#666666] hover:text-[#171717] hover:bg-[#f4f4f5] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default DrawingToolbar;
