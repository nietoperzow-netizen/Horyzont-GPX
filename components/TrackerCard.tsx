import React from 'react';
import { ChevronDown, ChevronUp, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { Language } from '../translations';
import { SavedRoute, TrackerInstance } from '../types';
import { inferBatteryTier } from '../services/batteryService';
import TrackerBatteryControl from './TrackerBatteryControl';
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
  onCycleBatteryTier: () => void;
  onToggleCollapsed: () => void;
  onStartDrawing: () => void;
  onEditSavedRoute?: () => void;
  onRemove: () => void;
  onUpdateField: <K extends keyof TrackerInstance>(field: K, value: TrackerInstance[K]) => void;
  onSelectRoute: (value: string) => void;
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
    tooltipTrackerSpeed: string;
    labelTrackerSpeed: string;
    batteryTitlePrefix: string;
    batteryTierHigh: string;
    batteryTierMedium: string;
    batteryTierLow: string;
    batteryClickHint: string;
  };
}

const SPEED_MULTIPLIERS = [0.5, 0.7, 1, 1.5, 2, 3, 5];

const TrackerCard: React.FC<TrackerCardProps> = ({
  tracker,
  index,
  isSelected,
  isDrawingTarget: _isDrawingTarget,
  savedRoutes,
  lang: _lang,
  onSelect,
  onToggleRunning,
  onCycleBatteryTier,
  onToggleCollapsed,
  onStartDrawing,
  onEditSavedRoute,
  onRemove,
  onUpdateField,
  onSelectRoute,
  labels
}) => {
  const cardId = index === 0 ? 'tour-first-tracker' : undefined;
  const batteryTier = tracker.batteryTier ?? inferBatteryTier(tracker.battery);
  const batteryLabels = {
    titlePrefix: labels.batteryTitlePrefix,
    tierHigh: labels.batteryTierHigh,
    tierMedium: labels.batteryTierMedium,
    tierLow: labels.batteryTierLow,
    clickHint: labels.batteryClickHint
  };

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
          <TrackerBatteryControl
            tier={batteryTier}
            battery={tracker.battery}
            onCycleTier={onCycleBatteryTier}
            compact
            labels={batteryLabels}
          />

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
      {/* Top Row: Color dot, Name, ID (50%), Collapse, Delete */}
      <div className="grid grid-cols-12 gap-2 items-center">
        <div className="col-span-4 flex items-center gap-2 min-w-0">
          <StatusDot color={tracker.color} ring />
          <Input
            type="text"
            variant="subtle"
            inputSize="sm"
            value={tracker.name}
            onChange={(e) => onUpdateField('name', e.target.value)}
            onClick={(e) => e.stopPropagation()}
            className="px-2 py-1.5 font-medium flex-1 min-w-0"
            placeholder={labels.placeholderTrackerName}
          />
        </div>

        <div className="col-span-6 flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] text-[#888888] font-mono shrink-0">ID</span>
          <Input
            type="text"
            variant="subtle"
            mono
            inputSize="sm"
            value={tracker.id}
            onChange={(e) => onUpdateField('id', e.target.value)}
            onClick={(e) => e.stopPropagation()}
            className="px-2.5 py-1.5 w-full min-w-0"
            placeholder={labels.placeholderDeviceId}
          />
        </div>

        <div className="col-span-2 flex items-center justify-end gap-0.5 shrink-0">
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

      {/* Route Selection (8 cols) & Speed (4 cols) */}
      <div className="grid grid-cols-12 gap-2">
        <div className="col-span-8">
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
            selectSize="sm"
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'action:draw') {
                onStartDrawing();
              } else {
                onSelectRoute(val);
              }
            }}
            onClick={(e) => e.stopPropagation()}
            value={tracker.savedRouteId ? `saved:${tracker.savedRouteId}` : ''}
          >
            <option value="" disabled>
              {labels.selectPlaceholder}
            </option>
            <option value="action:draw" className="font-semibold text-[#0070f3]">
              ✏️ {labels.btnDrawRoute}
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
          </Select>
        </div>

        <div className="col-span-4">
          <div className="flex items-center justify-between gap-1 mb-1">
            <FieldLabel className="mb-0 truncate" title={labels.tooltipTrackerSpeed}>
              {labels.labelTrackerSpeed}
            </FieldLabel>
          </div>
          <Select
            mono
            selectSize="sm"
            value={tracker.speedMultiplier}
            onChange={(e) => onUpdateField('speedMultiplier', Number(e.target.value))}
            onClick={(e) => e.stopPropagation()}
            className="px-2 py-1.5"
          >
            {SPEED_MULTIPLIERS.map((mult) => (
              <option key={mult} value={mult}>
                {mult}x
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Progress / Status / Battery & Play */}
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
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <TrackerBatteryControl
            tier={batteryTier}
            battery={tracker.battery}
            onCycleTier={onCycleBatteryTier}
            labels={batteryLabels}
          />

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
      </div>
    </Card>
  );
};

export default TrackerCard;
