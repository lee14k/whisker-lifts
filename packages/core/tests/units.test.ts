import { describe, it, expect } from 'vitest';
import {
  convertWeight,
  convertDistance,
  KG_PER_LB,
  KM_PER_MI,
  formatWeight,
  formatDistance,
} from '../src/units.js';

describe('convertWeight', () => {
  it('identity returns unchanged', () => {
    expect(convertWeight(60, 'kg', 'kg')).toBeCloseTo(60, 10);
    expect(convertWeight(135, 'lb', 'lb')).toBeCloseTo(135, 10);
  });

  it('kg → lb uses 2.20462...', () => {
    expect(convertWeight(1, 'kg', 'lb')).toBeCloseTo(2.20462262, 6);
    expect(convertWeight(60, 'kg', 'lb')).toBeCloseTo(132.277357, 5);
  });

  it('lb → kg is the inverse', () => {
    expect(convertWeight(135, 'lb', 'kg')).toBeCloseTo(61.23497, 5);
    // roundtrip
    const start = 82.5;
    const there = convertWeight(start, 'kg', 'lb');
    const back = convertWeight(there, 'lb', 'kg');
    expect(back).toBeCloseTo(start, 10);
  });

  it('KG_PER_LB constant matches the kilogram value of 1 lb', () => {
    expect(KG_PER_LB).toBeCloseTo(0.45359237, 8);
  });
});

describe('convertDistance', () => {
  it('identity returns unchanged', () => {
    expect(convertDistance(5, 'km', 'km')).toBeCloseTo(5, 10);
    expect(convertDistance(3, 'mi', 'mi')).toBeCloseTo(3, 10);
  });

  it('km → mi uses 0.6213712', () => {
    expect(convertDistance(1, 'km', 'mi')).toBeCloseTo(0.6213712, 6);
    expect(convertDistance(5, 'km', 'mi')).toBeCloseTo(3.106856, 5);
  });

  it('mi → km is the inverse', () => {
    expect(convertDistance(1, 'mi', 'km')).toBeCloseTo(1.609344, 6);
    const start = 5;
    const there = convertDistance(start, 'km', 'mi');
    const back = convertDistance(there, 'mi', 'km');
    expect(back).toBeCloseTo(start, 10);
  });

  it('KM_PER_MI constant matches', () => {
    expect(KM_PER_MI).toBeCloseTo(1.609344, 8);
  });
});

describe('formatWeight', () => {
  it('formats kg with no decimals when integer-valued', () => {
    expect(formatWeight(60, 'kg')).toBe('60 kg');
    expect(formatWeight(60.0, 'kg')).toBe('60 kg');
  });

  it('formats kg with up to 2 decimals when fractional', () => {
    expect(formatWeight(2.5, 'kg')).toBe('2.5 kg');
    expect(formatWeight(2.55, 'kg')).toBe('2.55 kg');
    expect(formatWeight(2.555, 'kg')).toBe('2.56 kg');
  });

  it('formats lb similarly', () => {
    expect(formatWeight(135, 'lb')).toBe('135 lb');
    expect(formatWeight(132.277, 'lb')).toBe('132.28 lb');
  });
});

describe('formatDistance', () => {
  it('formats km with up to 2 decimals', () => {
    expect(formatDistance(5, 'km')).toBe('5 km');
    expect(formatDistance(5.5, 'km')).toBe('5.5 km');
    expect(formatDistance(5.555, 'km')).toBe('5.56 km');
  });

  it('formats mi similarly', () => {
    expect(formatDistance(3, 'mi')).toBe('3 mi');
    expect(formatDistance(3.106856, 'mi')).toBe('3.11 mi');
  });
});
