import React from 'react';
import { BatteryFull, BatteryLow, BatteryMedium } from 'lucide-react';
import { BatteryTier } from '../types';
import { BATTERY_TIER_RANGES } from '../services/batteryService';
import { cn } from './ui';

export interface TrackerBatteryControlProps {
  tier: BatteryTier;
  battery: number;
  onCycleTier: () => void;
  compact?: boolean;
  labels: {
    titlePrefix: string;
    tierHigh: string;
    tierMedium: string;
    tierLow: string;
    clickHint: string;
  };
}

const TIER_STYLES: Record<
  BatteryTier,
  {
    Icon: React.FC<{ className?: string }>;
    containerClass: string;
  }
> = {
  high: {
    Icon: BatteryFull,
    containerClass:
      'text-[#15803d] border-[#bbf7d0] bg-[#f0fdf4] hover:bg-[#dcfce7] hover:border-[#86efac]'
  },
  medium: {
    Icon: BatteryMedium,
    containerClass:
      'text-[#b45309] border-[#fde68a] bg-[#fffbeb] hover:bg-[#fef3c7] hover:border-[#fcd34d]'
  },
  low: {
    Icon: BatteryLow,
    containerClass:
      'text-[#dc2626] border-[#fecaca] bg-[#fef2f2] hover:bg-[#fee2e2] hover:border-[#fca5a5]'
  }
};

const TrackerBatteryControl: React.FC<TrackerBatteryControlProps> = ({
  tier,
  battery,
  onCycleTier,
  compact = false,
  labels
}) => {
  const { Icon, containerClass } = TIER_STYLES[tier];
  const range = BATTERY_TIER_RANGES[tier];
  const tierLabel =
    tier === 'high'
      ? labels.tierHigh
      : tier === 'medium'
        ? labels.tierMedium
        : labels.tierLow;

  const tooltip = `${labels.titlePrefix}: ${tierLabel} (${range.min}–${range.max}%) · ${battery}% — ${labels.clickHint}`;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCycleTier();
      }}
      title={tooltip}
      aria-label={tooltip}
      className={cn(
        'inline-flex items-center justify-between gap-1 h-7 rounded-md border font-mono tabular-nums text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#171717]/20',
        compact ? 'w-[56px] px-1.5' : 'w-[60px] px-2',
        containerClass
      )}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span className="w-[3ch] text-right">{battery}%</span>
    </button>
  );
};

export default TrackerBatteryControl;
