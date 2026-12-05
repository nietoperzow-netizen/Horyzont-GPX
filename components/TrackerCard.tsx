import React from 'react';
import { ChevronDown, ChevronUp, Pause, Pencil, Play, Trash2, Upload } from 'lucide-react';
import { PRESET_ROUTES } from '../constants';
import { Language } from '../translations';
import { SavedRoute, TrackerInstance } from '../types';
import { Button, Card, FieldLabel, Input, Select, StatusDot, cn } from './ui';

interface TrackerCardProps {
  tracker: TrackerInstance;
  index: number;
  isSelected: boolean;
  isDrawingTarget: boolean;
  savedRoutes: SavedRoute[];
  lang: Language;
  onSelect: () => void;
  onToggleRunning: () => void;
  onToggleCollapsed: () => void;
  onStartDrawing: () => void;
  onEditSavedRoute?: () => void;
  onRemove: () => void;
  onUpdateField: <K extends keyof TrackerInstance>(field: K, value: TrackerInstance[K]) => void;
  onSelectRoute: (value: string) => void;
  onUploadFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  labels: {
    statusTransmittingLower: string;
    statusReady: string;
    statusNoRoute: string;
    btnPause: string;
    btnStart: string;
    titleExpandCard: string;
    titleCollapseCard: string;
    titleDeleteTracker: string;
    placeholderTrackerName: string;
    placeholderDeviceId: string;
    btnDrawRoute: string;
    btnEditRoute: string;
    labelPresetGpx: string;
    selectPlaceholder: string;
    savedRoutesGroupLabel: string;
    labelCustomGpx: string;
    btnChooseFile: string;
    tooltipTrackerSpeed: string;
    labelTrackerSpeed: string;
  };
}

const SPEED_MULTIPLIERS = [0.5, 0.7, 1, 1.5, 2, 3, 5];

const TrackerCard: React.FC<TrackerCardProps> = ({
  tracker,
  index,
  isSelected,
  isDrawingTarget,
  savedRoutes,
  lang,
  onSelect,
  onToggleRunning,
  onToggleCollapsed,
  onStartDrawing,
  onEditSavedRoute,
  onRemove,
  onUpdateField,
  onSelectRoute,
  onUploadFile,
  labels
}) => {
  const cardId = index === 0 ? 'tour-first-tracker' : undefined;

  if (tracker.isCollapsed) {
    return (
      <Card
        id={cardId}
        interactive
        selected={isSelected}
        onClick={onSelect}
        className="px-3 py-2.5 flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <StatusDot color={tracker.color} ring />
          <span className="text-xs font-medium text-[#171717] truncate">
            {tracker.name || tracker.id}
          </span>
          <span className="text-[#d4d4d8] shrink-0">·</span>
          <span
            className={cn(
              'text-[11px] font-medium whitespace-nowrap shrink-0',
              tracker.isRunning ? 'text-[#0070f3]' : 'text-[#666666]'
            )}
          >
            {tracker.isRunning
              ? labels.statusTransmittingLower
              : tracker.route.length > 0
                ? labels.statusReady
                : labels.statusNoRoute}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#888888] whitespace-nowrap shrink-0">
            {tracker.currentIndex}/{tracker.route.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            variant={tracker.isRunning ? 'warningSoft' : 'primary'}
            size="xs"
            onClick={(e) => {
              e.stopPropagation();
              onToggleRunning();
            }}
            disabled={tracker.route.length === 0}
            className="px-2.5"
          >
            {tracker.isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {tracker.isRunning ? labels.btnPause : labels.btnStart}
          </Button>

          <Button
            variant="ghost"
            size="iconSm"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapsed();
            }}
            title={labels.titleExpandCard}
            className="p-1 text-[#888888] hover:bg-[#fafafa]"
          >
            <ChevronDown className="w-4 h-4" />
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card
      id={cardId}
      interactive
      selected={isSelected}
      onClick={onSelect}
      className="p-3.5 space-y-3 relative"
    >
      {/* Top Row: Color dot, Name, ID, Draw, Collapse, Delete */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <StatusDot color={tracker.color} ring />
          <Input
            type="text"
            variant="subtle"
            value={tracker.name}
            onChange={(e) => onUpdateField('name', e.target.value)}
            onClick={(e) => e.stopPropagation()}
            className="px-2 py-1 font-medium w-28"
            placeholder={labels.placeholderTrackerName}
          />
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <span className="text-[11px] text-[#888888] font-mono shrink-0">ID</span>
            <Input
              type="text"
              variant="subtle"
              mono
              value={tracker.id}
              onChange={(e) => onUpdateField('id', e.target.value)}
              onClick={(e) => e.stopPropagation()}
              className="px-2 py-1"
              placeholder={labels.placeholderDeviceId}
            />
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            variant={isDrawingTarget ? 'primary' : 'secondary'}
            size="xs"
            onClick={(e) => {
              e.stopPropagation();
              onStartDrawing();
            }}
            title={labels.btnDrawRoute}
          >
            <Pencil className="w-3 h-3" />
            <span className="hidden sm:inline">{labels.btnDrawRoute}</span>
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapsed();
            }}
            title={labels.titleCollapseCard}
            className="text-[#888888] hover:bg-[#fafafa]"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="dangerGhost"
            size="iconSm"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            title={labels.titleDeleteTracker}
            className="text-[#888888]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* Route Selection & Speed per tracker */}
      <div className="grid grid-cols-12 gap-2">
        <div className="col-span-5">
          <div className="flex items-center justify-between gap-1 mb-1">
            <FieldLabel className="mb-0">{labels.labelPresetGpx}</FieldLabel>
            {tracker.savedRouteId && onEditSavedRoute && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditSavedRoute();
                }}
                title={labels.btnEditRoute}
                className="text-[10px] font-medium text-[#0070f3] hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <Pencil className="w-2.5 h-2.5" />
                <span>{labels.btnEditRoute}</span>
              </button>
            )}
          </div>
          <Select
            onChange={(e) => onSelectRoute(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            value={tracker.savedRouteId ? `saved:${tracker.savedRouteId}` : (tracker.presetId || '')}
          >
            <option value="" disabled>
              {labels.selectPlaceholder}
            </option>
            {savedRoutes.length > 0 && (
              <optgroup label={labels.savedRoutesGroupLabel}>
                {savedRoutes.map((sr) => (
                  <option key={sr.id} value={`saved:${sr.id}`}>
                    ★ {sr.name}
                  </option>
                ))}
              </optgroup>
            )}
            {PRESET_ROUTES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name[lang]}
              </option>
            ))}
          </Select>
        </div>

        <div className="col-span-4">
          <FieldLabel className="truncate">
            {tracker.gpxFileName ? tracker.gpxFileName : labels.labelCustomGpx}
          </FieldLabel>
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative overflow-hidden bg-white border border-[#eaeaea] hover:border-[#171717] hover:bg-[#fafafa] rounded-md px-2 py-1.5 text-center cursor-pointer transition-colors"
          >
            <input
              type="file"
              accept=".gpx"
              onChange={onUploadFile}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
            <span className="text-xs font-medium text-[#171717] flex items-center justify-center gap-1 whitespace-nowrap">
              <Upload className="w-3 h-3 text-[#666666] shrink-0" />
              <span className="truncate">{labels.btnChooseFile}</span>
            </span>
          </div>
        </div>

        <div className="col-span-3">
          <FieldLabel className="truncate" title={labels.tooltipTrackerSpeed}>
            {labels.labelTrackerSpeed}
          </FieldLabel>
          <Select
            mono
            value={tracker.speedMultiplier}
            onChange={(e) => onUpdateField('speedMultiplier', Number(e.target.value))}
            onClick={(e) => e.stopPropagation()}
            className="px-1.5"
          >
            {SPEED_MULTIPLIERS.map((mult) => (
              <option key={mult} value={mult}>
                {mult}x
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Progress / Status / Individual Play */}
      <div className="flex items-center justify-between pt-2.5 border-t border-[#f0f0f0] text-xs gap-2">
        <div className="flex items-center gap-1.5 text-[11px] min-w-0">
          <StatusDot size="sm" active={tracker.isRunning} />
          <span
            className={cn(
              'font-medium whitespace-nowrap',
              tracker.isRunning ? 'text-[#0070f3]' : 'text-[#666666]'
            )}
          >
            {tracker.isRunning ? labels.statusTransmittingLower : labels.statusReady}
          </span>
          <span className="text-[#d4d4d8]">·</span>
          <span className="font-mono tabular-nums text-[#171717] whitespace-nowrap">
            {tracker.currentIndex} / {tracker.route.length} pkt
          </span>
          <span className="text-[#d4d4d8]">·</span>
          <span className="font-mono tabular-nums text-[#888888] whitespace-nowrap">
            {tracker.battery}%
          </span>
        </div>

        <Button
          variant={tracker.isRunning ? 'warningSoft' : 'primary'}
          size="xs"
          onClick={(e) => {
            e.stopPropagation();
            onToggleRunning();
          }}
          disabled={tracker.route.length === 0}
          className="px-3"
        >
          {tracker.isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          {tracker.isRunning ? labels.btnPause : labels.btnStart}
        </Button>
      </div>
    </Card>
  );
};

export default TrackerCard;
