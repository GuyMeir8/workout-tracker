import { describe, expect, it } from 'vitest';
import { AGE_YEARS, currentAge, HEIGHT_CM, parseBodyNumber } from './body';

describe('about you', () => {
  it('adds a year to the age for every full year since it was entered', () => {
    const age = { years: 30, on: '2026-12-23' };
    expect(currentAge(age, '2026-12-23')).toBe(30);
    expect(currentAge(age, '2027-12-22')).toBe(30);
    expect(currentAge(age, '2027-12-23')).toBe(31);
    expect(currentAge(age, '2029-01-05')).toBe(32);
    // A phone whose date is behind never makes someone younger.
    expect(currentAge(age, '2025-01-01')).toBe(30);
    expect(currentAge(undefined, '2026-12-23')).toBeNull();
  });

  it('accepts numbers in range, an empty box, and nothing else', () => {
    expect(parseBodyNumber('178', HEIGHT_CM)).toBe(178);
    expect(parseBodyNumber('100', HEIGHT_CM)).toBe(100);
    expect(parseBodyNumber('17', HEIGHT_CM)).toBeUndefined();
    expect(parseBodyNumber('231', HEIGHT_CM)).toBeUndefined();
    expect(parseBodyNumber('30', AGE_YEARS)).toBe(30);
    expect(parseBodyNumber('5', AGE_YEARS)).toBeUndefined();
    expect(parseBodyNumber('', AGE_YEARS)).toBeNull();
  });
});
