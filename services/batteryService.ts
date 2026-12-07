import { BatteryTier } from '../types';

export interface BatteryRangeSpec {
  min: number;
  max: number;
}

export const BATTERY_TIER_RANGES: Record<BatteryTier, BatteryRangeSpec> = {
  high: { min: 50, max: 90 },
  medium: { min: 10, max: 50 },
  low: { min: 5, max: 10 }
};

export const BATTERY_TIER_CYCLE: BatteryTier[] = ['high', 'medium', 'low'];

export const isBatteryTier = (value: unknown): value is BatteryTier => {
  return value === 'high' || value === 'medium' || value === 'low';
};

export const getNextBatteryTier = (currentTier: BatteryTier): BatteryTier => {
  const idx = BATTERY_TIER_CYCLE.indexOf(currentTier);
  if (idx === -1) return 'high';
  return BATTERY_TIER_CYCLE[(idx + 1) % BATTERY_TIER_CYCLE.length];
};

/**
 * Picks a random integer strictly inside (min, max] so the simulated value
 * always falls inside the configured tier range while having room to decrease
 * gradually toward the tier minimum.
 */
export const pickRandomBatteryInTier = (tier: BatteryTier): number => {
  const { min, max } = BATTERY_TIER_RANGES[tier];
  const lowerBound = Math.min(max, min + 1);
  return Math.floor(Math.random() * (max - lowerBound + 1)) + lowerBound;
};

export const inferBatteryTier = (battery: number): BatteryTier => {
  if (!Number.isFinite(battery)) return 'high';
  if (battery <= BATTERY_TIER_RANGES.low.max) return 'low';
  if (battery < BATTERY_TIER_RANGES.high.min) return 'medium';
  return 'high';
};

export const clampBatteryToTier = (battery: number, tier: BatteryTier): number => {
  const { min, max } = BATTERY_TIER_RANGES[tier];
  if (!Number.isFinite(battery)) return pickRandomBatteryInTier(tier);
  return Math.min(max, Math.max(min, Math.round(battery)));
};

export const createTrackerBatteryState = (
  tier: BatteryTier = 'high'
): { batteryTier: BatteryTier; batteryStart: number; battery: number } => {
  const start = pickRandomBatteryInTier(tier);
  return {
    batteryTier: tier,
    batteryStart: start,
    battery: start
  };
};

export const computeNextSimulationBattery = (
  tier: BatteryTier,
  startBattery: number | undefined,
  currentBattery: number,
  currentIndex: number,
  totalPoints: number
): number => {
  const { min, max } = BATTERY_TIER_RANGES[tier];
  const safeCurrent = Math.min(max, Math.max(min, Math.round(currentBattery)));
  if (safeCurrent <= min) return min;

  const safeStart =
    typeof startBattery === 'number' && Number.isFinite(startBattery)
      ? Math.min(max, Math.max(min + 1, Math.round(startBattery)))
      : max;

  const safeTotal = Math.max(1, totalPoints);
  if (currentIndex === 0 && safeCurrent === safeStart && safeTotal > 1) {
    return safeStart;
  }

  const dropSpan = Math.max(1, safeStart - min);

  if (safeTotal <= dropSpan) {
    const dropPerStep = Math.max(1, Math.ceil(dropSpan / safeTotal));
    return Math.max(min, safeCurrent - dropPerStep);
  }

  const stepEvery = Math.max(1, Math.floor(safeTotal / dropSpan));
  if ((currentIndex + 1) % stepEvery === 0) {
    return Math.max(min, safeCurrent - 1);
  }

  return safeCurrent;
};
