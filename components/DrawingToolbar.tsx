import React from 'react';
import {
  MousePointer2,
  Pencil,
  Route,
  Circle,
  Undo2,
  Trash2,
  Check,
  X,
  Magnet,
  RotateCcw,
  Eraser,
  Car,
  Bike,
  Footprints,
  Loader2
} from 'lucide-react';
import { DrawingSegment, DrawingTool, RoadProfile } from '../types';
import { Badge, Button, HintTooltip, Input, RangeSlider, UI_TOKENS, cn } from './ui';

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
  segments: DrawingSegment[];
  selectedSegmentId: string | null;
  onSelectSegment: (segmentId: string) => void;
  onChangeSegmentDensityFactor: (segmentId: string, factor: number) => void;
  ellipseDimensions: { widthMeters: number; heightMeters: number } | null;
  onUpdateEllipseDimensions?: (widthMeters: number, heightMeters: number) => void;
  roadProfile: RoadProfile;
  onChangeRoadProfile: (profile: RoadProfile) => void;
  roadStatus?: 'idle' | 'loading_grid' | 'routing' | 'zoom_too_low' | 'no_match';
  labels: {
    toolCursor: string;
    toolFreehand: string;
    toolRoad: string;
    toolRoadHint: string;
    toolPolyline: string;
    toolEllipse: string;
    toolEraser: string;
    toolEraserHint: string;
    toolUndo: string;
    toolClear: string;
    btnSaveRoute: string;
    btnCloseDraw: string;
    labelRoadProfile: string;
    roadProfileCar: string;
    roadProfileBike: string;
    roadProfileFoot: string;
    roadGridLoading: string;
    roadRoutingLoading: string;
    roadZoomHint: string;
    roadNoMatchHint: string;
    labelGpxDensity: string;
    labelSegmentDensity: string;
    labelSegmentReset: string;
    labelDensitySpacing: string;
    labelEllipseWidth: string;
    labelEllipseLength: string;
    snapActiveHint: string;
  };
}

interface ToolDefinition {
  id: DrawingTool;
  icon: React.ReactNode;
  title: string;
  hint?: string;
  destructive?: boolean;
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
  segments,
  selectedSegmentId,
  onSelectSegment,
  onChangeSegmentDensityFactor,
  ellipseDimensions,
  onUpdateEllipseDimensions,
  roadProfile,
  onChangeRoadProfile,
  roadStatus = 'idle',
  labels
}) => {
  const tools: ToolDefinition[] = [
    { id: 'cursor', icon: <MousePointer2 className="w-4 h-4" />, title: labels.toolCursor },
    { id: 'freehand', icon: <Pencil className="w-4 h-4" />, title: labels.toolFreehand },
    {
      id: 'road',
      icon: <Route className="w-4 h-4" />,
      title: labels.toolRoad,
      hint: labels.toolRoadHint
    },
    { id: 'ellipse', icon: <Circle className="w-4 h-4" />, title: labels.toolEllipse },
    {
      id: 'eraser',
      icon: <Eraser className="w-4 h-4" />,
      title: labels.toolEraser,
      hint: labels.toolEraserHint,
      destructive: true
    }
  ];

  const roadProfiles: Array<{ id: RoadProfile; label: string; icon: React.ReactNode }> = [
    { id: 'car', label: labels.roadProfileCar, icon: <Car className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'bike', label: labels.roadProfileBike, icon: <Bike className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'foot', label: labels.roadProfileFoot, icon: <Footprints className="w-3.5 h-3.5 shrink-0" /> }
  ];

  const activeSegment =
    segments.find(s => s.id === selectedSegmentId) ||
    (segments.length > 0 ? segments[segments.length - 1] : null);
  const activeFactor = activeSegment?.densityFactor ?? 1;

  return (
    <div
      className={cn(
        'absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 max-w-[calc(100%-1.5rem)] pointer-events-none',
        UI_TOKENS.zIndex.drawingToolbar
      )}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {/* Top Parallel Bar: Global GPX Density Slider + Per-Segment Density Lever + Ellipse Controls */}
      <div
        className={cn(
          'pointer-events-auto bg-white/95 backdrop-blur-md border border-[#eaeaea] rounded-xl px-3.5 py-2 flex flex-col gap-2 w-full sm:w-auto',
          UI_TOKENS.elevation.floatingPanel
        )}
      >
        <div className="flex flex-wrap items-center justify-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-medium text-[#666666] whitespace-nowrap">
              {labels.labelGpxDensity}
            </span>
            <RangeSlider
              min={1}
              max={100}
              value={densityLevel}
              onChange={(e) => onChangeDensity(Number(e.target.value))}
              className="w-28 sm:w-36"
              aria-label={labels.labelGpxDensity}
            />
            <span className="text-[11px] font-mono tabular-nums text-[#171717] whitespace-nowrap w-[84px] text-right shrink-0">
              {labels.labelDensitySpacing}{' '}
              {spacingMeters >= 1000
                ? `${Number((spacingMeters / 1000).toFixed(1))} km`
                : `${spacingMeters} m`}
            </span>
          </div>

          <div className="w-px h-4 bg-[#eaeaea] hidden sm:block" />

          <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums shrink-0">
            <Badge variant="neutral" mono className="text-[11px] font-semibold w-[76px] justify-center shrink-0">
              {pointCount} pkt
            </Badge>
            <span className="text-[#666666] w-[68px] text-right whitespace-nowrap shrink-0">
              {distanceKm.toFixed(2)} km
            </span>
          </div>

          {ellipseDimensions && onUpdateEllipseDimensions && (
            <>
              <div className="w-px h-4 bg-[#eaeaea] hidden sm:block" />
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-[11px] text-[#666666]">
                  <span>{labels.labelEllipseWidth}</span>
                  <Input
                    type="number"
                    min={10}
                    step={20}
                    inputSize="xs"
                    mono
                    variant="subtle"
                    value={ellipseDimensions.widthMeters}
                    onChange={(e) => {
                      const nextW = Math.max(10, Number(e.target.value) || 10);
                      onUpdateEllipseDimensions(nextW, ellipseDimensions.heightMeters);
                    }}
                    className="w-16"
                  />
                  <span className="text-[10px] font-mono text-[#888888]">m</span>
                </label>
                <label className="flex items-center gap-1 text-[11px] text-[#666666]">
                  <span>{labels.labelEllipseLength}</span>
                  <Input
                    type="number"
                    min={10}
                    step={20}
                    inputSize="xs"
                    mono
                    variant="subtle"
                    value={ellipseDimensions.heightMeters}
                    onChange={(e) => {
                      const nextH = Math.max(10, Number(e.target.value) || 10);
                      onUpdateEllipseDimensions(ellipseDimensions.widthMeters, nextH);
                    }}
                    className="w-16"
                  />
                  <span className="text-[10px] font-mono text-[#888888]">m</span>
                </label>
              </div>
            </>
          )}
        </div>

        {/* Per-segment GPX density lever relative to global slider */}
        {activeSegment && (
          <div className="pt-1.5 border-t border-[#f0f0f0] flex flex-wrap items-center justify-center gap-2.5">
            <div className="flex items-center gap-1">
              <span className="text-[10px] uppercase tracking-wider font-medium text-[#888888] mr-1">
                {labels.labelSegmentDensity}
              </span>
              {segments.map((seg, idx) => {
                const isSelected = seg.id === activeSegment.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => onSelectSegment(seg.id)}
                    className={cn(
                      'w-[44px] px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums text-center whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-[#171717] text-white'
                        : 'bg-[#fafafa] hover:bg-[#f4f4f5] text-[#666666] border border-[#eaeaea]'
                    )}
                  >
                    #{idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-[#888888]">0.25x</span>
              <RangeSlider
                min={0.25}
                max={3}
                step={0.05}
                tone="accent"
                value={activeFactor}
                onChange={(e) => onChangeSegmentDensityFactor(activeSegment.id, Number(e.target.value))}
                className="w-24 sm:w-28"
                aria-label={labels.labelSegmentDensity}
              />
              <span className="text-[10px] font-mono text-[#888888]">3x</span>
              <Badge variant="accent" mono className="font-semibold w-[52px] justify-center shrink-0">
                {(() => {
                  const r = Number(activeFactor.toFixed(2));
                  return Number.isInteger(r) ? r.toFixed(1) : String(r);
                })()}x
              </Badge>
              {activeFactor !== 1 && (
                <Button
                  variant="ghost"
                  size="iconSm"
                  onClick={() => onChangeSegmentDensityFactor(activeSegment.id, 1)}
                  title={labels.labelSegmentReset}
                >
                  <RotateCcw className="w-3 h-3" />
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Road-Snap Profile Selector & Live Vector/Routing Feedback */}
        {activeTool === 'road' && (
          <div className="pt-1.5 border-t border-[#f0f0f0] flex flex-wrap items-center justify-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider font-medium text-[#888888] whitespace-nowrap">
                {labels.labelRoadProfile}
              </span>
              <div className="inline-flex items-center p-0.5 bg-[#f4f4f5] border border-[#eaeaea] rounded-lg">
                {roadProfiles.map((prof) => {
                  const isActiveProf = roadProfile === prof.id;
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => onChangeRoadProfile(prof.id)}
                      className={cn(
                        'px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                        isActiveProf
                          ? 'bg-white text-[#171717] shadow-sm'
                          : 'text-[#666666] hover:text-[#171717]'
                      )}
                    >
                      {prof.icon}
                      <span>{prof.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="w-px h-4 bg-[#eaeaea] hidden sm:block" />

            <div className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
              {(roadStatus === 'loading_grid' || roadStatus === 'routing') ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 text-[#0070f3] animate-spin shrink-0" />
                  <span className="text-[#0070f3] font-medium">
                    {roadStatus === 'routing' ? labels.roadRoutingLoading : labels.roadGridLoading}
                  </span>
                </>
              ) : roadStatus === 'zoom_too_low' ? (
                <span className="text-amber-700 font-medium">{labels.roadZoomHint}</span>
              ) : roadStatus === 'no_match' ? (
                <span className="text-amber-700 font-medium">{labels.roadNoMatchHint}</span>
              ) : (
                <span className="text-[#666666]">{labels.toolRoadHint}</span>
              )}
            </div>
          </div>
        )}

        {/* Active Eraser HINT */}
        {activeTool === 'eraser' && (
          <div className="pt-1.5 border-t border-[#f0f0f0] flex items-center justify-center gap-1.5 text-[11px] text-red-600 font-medium">
            <Eraser className="w-3.5 h-3.5 shrink-0" />
            <span>{labels.toolEraserHint}</span>
          </div>
        )}
      </div>

      {/* Bottom Main Tool Bar */}
      <div
        className={cn(
          'pointer-events-auto bg-white/95 backdrop-blur-md border border-[#eaeaea] rounded-xl p-1.5 flex flex-wrap items-center justify-center gap-1',
          UI_TOKENS.elevation.toolbar
        )}
      >
        {tools.map((tool) => {
          const isActive = activeTool === tool.id;
          return (
            <HintTooltip key={tool.id} title={tool.title} description={tool.hint} side="top">
              <Button
                variant={tool.destructive ? 'dangerGhost' : 'ghost'}
                size="icon"
                active={isActive}
                onClick={() => onSelectTool(tool.id)}
                title={tool.hint || tool.title}
                aria-label={tool.title}
              >
                {tool.icon}
              </Button>
            </HintTooltip>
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

        <Button
          variant="ghost"
          size="icon"
          onClick={onUndo}
          disabled={!canUndo}
          title={labels.toolUndo}
          aria-label={labels.toolUndo}
        >
          <Undo2 className="w-4 h-4" />
        </Button>

        <Button
          variant="dangerGhost"
          size="icon"
          onClick={onClear}
          disabled={!canUndo}
          title={labels.toolClear}
          aria-label={labels.toolClear}
        >
          <Trash2 className="w-4 h-4" />
        </Button>

        <div className="w-px h-5 bg-[#eaeaea] mx-1" />

        <Button
          variant="primary"
          size="sm"
          onClick={onSave}
          disabled={!canSave}
          className="h-9"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{labels.btnSaveRoute}</span>
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          title={labels.btnCloseDraw}
          aria-label={labels.btnCloseDraw}
        >
          <X className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
};

export default DrawingToolbar;
