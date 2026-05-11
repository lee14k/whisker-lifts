export type WeightUnit = 'kg' | 'lb';
export type DistanceUnit = 'km' | 'mi';

/** 1 lb in kg. Exact per the international avoirdupois pound. */
export const KG_PER_LB = 0.45359237;

/** 1 mi in km. Exact per the international mile. */
export const KM_PER_MI = 1.609344;

export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return value;
  return from === 'kg' ? value / KG_PER_LB : value * KG_PER_LB;
}

export function convertDistance(value: number, from: DistanceUnit, to: DistanceUnit): number {
  if (from === to) return value;
  return from === 'km' ? value / KM_PER_MI : value * KM_PER_MI;
}

/**
 * Format a weight for display. Drops trailing zeros after the decimal,
 * rounds to at most 2 decimal places.
 */
export function formatWeight(value: number, unit: WeightUnit): string {
  return `${roundTo(value, 2)} ${unit}`;
}

/**
 * Format a distance for display. Same rounding rules as formatWeight.
 */
export function formatDistance(value: number, unit: DistanceUnit): string {
  return `${roundTo(value, 2)} ${unit}`;
}

function roundTo(value: number, maxDecimals: number): string {
  // Use exponential notation to avoid binary float rounding errors in toFixed.
  const factor = Math.pow(10, maxDecimals);
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Number(rounded.toFixed(maxDecimals)).toString();
}
