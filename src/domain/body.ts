import { differenceInYears, parseISO } from 'date-fns';
import type { AgeEntry, DateKey } from './types';

export const HEIGHT_CM = { min: 100, max: 230 } as const;
export const AGE_YEARS = { min: 10, max: 110 } as const;

/** Age today: the age typed in, plus a year for every full year since then. */
export function currentAge(age: AgeEntry | undefined, today: DateKey): number | null {
  if (!age) return null;
  return age.years + Math.max(0, differenceInYears(parseISO(today), parseISO(age.on)));
}

/** A typed whole number: null when the box is empty, undefined when it's out of range. */
export function parseBodyNumber(text: string, range: { min: number; max: number }): number | null | undefined {
  if (!text.trim()) return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= range.min && n <= range.max ? n : undefined;
}
