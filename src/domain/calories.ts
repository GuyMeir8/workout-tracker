import { addDays, differenceInCalendarDays, parseISO } from 'date-fns';
import { activityType } from './activities';
import { toDateKey } from './dates';
import { countedSessions } from './progress';
import { liveSteps } from './steps';
import type { Activity, DateKey, Session, Sex, StepsEntry } from './types';

/*
 * Estimated energy use. Three parts, chosen so nothing counts twice:
 *
 * 1. Base: resting burn (Mifflin-St Jeor) x 1.4, which covers digestion and
 *    an ordinary, mostly sitting day. For people with 5,000-8,000 steps the
 *    total then lands near the 2023 Dietary Reference Intakes equations for
 *    "inactive" and "low active" adults (see the tests).
 * 2. Walking: the extra cost of the steps, without the steps of logged runs
 *    and walks.
 * 3. Workouts and activities: only what they add on top of resting.
 *
 * MET values: 2024 Compendium of Physical Activities, lowered where a session
 * is usually full of breaks (climbing, ball games).
 */

export interface Body {
  sex: Sex;
  heightCm: number;
  age: number;
  kg: number;
}

/** The formulas are made for adults. */
export const CALORIES_MIN_AGE = 18;
/** Likely error of a weekly average, either way. */
export const CALORIES_ERROR = 0.12;
/** Used when no steps are logged at all. */
export const ASSUMED_STEPS = 5000;

const BASE_FACTOR = 1.4;
/** Extra kcal per kg per km on the flat (ACSM: 0.1 and 0.2 ml O2 per kg per m). */
const WALK_KCAL = 0.5;
const RUN_KCAL = 1;
const RUN_STEPS_PER_MIN = 160;
const WALK_STEPS_PER_MIN = 110;
const STRENGTH_MET = 3.5;
const TYPICAL_WORKOUT_MIN = 45;

/** Resting burn in kcal a day (Mifflin-St Jeor). */
export function restingKcal(b: Body): number {
  return 10 * b.kg + 6.25 * b.heightCm - 5 * b.age + (b.sex === 'male' ? 5 : -161);
}

/** Walking distance of a number of steps, from height. */
const stepsToKm = (steps: number, heightCm: number) => (steps * 0.415 * heightCm) / 100_000;

/** Extra kcal of walking this many steps. */
export function stepsKcal(steps: number, b: Body): number {
  return stepsToKm(steps, b.heightCm) * b.kg * WALK_KCAL;
}

const metKcal = (met: number, minutes: number, kg: number) => ((met - 1) * kg * minutes) / 60;

/** METs by icon: the user's own activity types only have an icon to go by. */
const ICON_MET: Record<string, number> = {
  strength: STRENGTH_MET,
  run: 9,
  walk: 3.5,
  yoga: 2.3,
  stretch: 2.3,
  climb: 5,
  bike: 5.8,
  swim: 5.8,
  ball: 5,
  sail: 3,
  snow: 5,
  cardio: 5,
};
const OTHER_MET = 3.5;
const YOGA_MET: Record<string, number> = { vinyasa: 2.7, power: 4, ashtanga: 3.5 };

type ActivityLike = Pick<Activity, 'typeId' | 'durationSec' | 'data'>;

const kmOf = (a: ActivityLike) => {
  const km = Number(a.data.distanceKm);
  return Number.isFinite(km) && km > 0 ? km : null;
};

/** Extra kcal of an activity, on top of resting. */
export function activityKcal(a: ActivityLike, kg: number): number {
  const icon = activityType(a.typeId).icon;
  const km = kmOf(a);
  if (km && icon === 'run') return km * kg * RUN_KCAL;
  if (km && icon === 'walk') return km * kg * WALK_KCAL;
  const style = typeof a.data.style === 'string' ? a.data.style.trim().toLowerCase() : '';
  const met = (icon === 'yoga' ? YOGA_MET[style] : undefined) ?? ICON_MET[icon] ?? OTHER_MET;
  return metKcal(met, a.durationSec / 60, kg);
}

/** Steps a logged run or walk already accounts for; 0 for other activities. */
export function activitySteps(a: ActivityLike, heightCm: number): number {
  const icon = activityType(a.typeId).icon;
  const km = kmOf(a);
  const min = a.durationSec / 60;
  // Running steps are about 1 m long; walking steps depend on height.
  if (icon === 'run') return min > 0 ? min * RUN_STEPS_PER_MIN : (km ?? 0) * 1000;
  if (icon === 'walk') return km ? km / stepsToKm(1, heightCm) : min * WALK_STEPS_PER_MIN;
  return 0;
}

/**
 * Length of a strength workout. Times that can't be right (never finished,
 * finished within 5 minutes or left open for over 3 hours) count as a typical
 * workout. The run on its Run card is logged separately, so it's taken off.
 */
export function workoutMinutes(s: Pick<Session, 'startedAt' | 'finishedAt'>, runSec = 0): number {
  const min = s.finishedAt ? (Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60_000 : NaN;
  if (!(min >= 5 && min <= 180)) return TYPICAL_WORKOUT_MIN;
  return Math.max(5, min - runSec / 60);
}

export interface CaloriePart {
  key: string;
  icon: string | null;
  name: string;
  /** Average kcal per day. */
  kcal: number;
}

export interface CalorieEstimate {
  /** Averages per day. */
  total: number;
  low: number;
  high: number;
  /** Base first, then steps, then workouts and activities, most first. */
  parts: CaloriePart[];
  /** Days averaged. */
  days: number;
  /** Days in the period with steps logged. */
  stepDays: number;
  /** Only today is available, so the day isn't complete yet. */
  todayOnly: boolean;
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;

/**
 * Average daily energy use from `from` to yesterday (today isn't over yet).
 * Starts at the first thing ever logged, so time before using the app doesn't
 * count as days without training.
 */
export function estimateCalories(opts: {
  body: Body;
  sessions: readonly Session[];
  activities: readonly Activity[];
  steps: readonly StepsEntry[];
  from: DateKey;
  today: DateKey;
}): CalorieEstimate {
  const { body, today } = opts;
  const sessions = countedSessions(opts.sessions);
  const activities = opts.activities.filter((a) => !a.deletedAt);
  const steps = liveSteps(opts.steps);

  const first = [...sessions, ...activities, ...steps].map((x) => x.date).sort()[0] ?? today;
  const yesterday = toDateKey(addDays(parseISO(today), -1));
  const start = first > opts.from ? first : opts.from;
  const todayOnly = start > yesterday;
  const from = todayOnly ? today : start;
  const to = todayOnly ? today : yesterday;
  const days = differenceInCalendarDays(parseISO(to), parseISO(from)) + 1;
  const inPeriod = (x: { date: DateKey }) => x.date >= from && x.date <= to;

  // Steps: days without an entry count as an average logged day.
  const counted = new Map<DateKey, number>();
  for (const a of activities) counted.set(a.date, (counted.get(a.date) ?? 0) + activitySteps(a, body.heightCm));
  const own = (e: StepsEntry) => Math.max(0, e.steps - (counted.get(e.date) ?? 0));
  const inRange = steps.filter(inPeriod);
  const usable = inRange.length ? inRange : steps.filter((e) => e.date <= to);
  const perDay = usable.length ? usable.reduce((n, e) => n + own(e), 0) / usable.length : ASSUMED_STEPS;

  const extra = new Map<string, CaloriePart>();
  const add = (key: string, icon: string, name: string, kcal: number) => {
    const p = extra.get(key) ?? { key, icon, name, kcal: 0 };
    p.kcal += kcal / days;
    extra.set(key, p);
  };
  const activityById = new Map(activities.map((a) => [a.id, a]));
  for (const s of sessions.filter(inPeriod)) {
    const min = workoutMinutes(s, activityById.get(`run-${s.id}`)?.durationSec);
    add('strength', 'strength', 'Resistance training', metKcal(STRENGTH_MET, min, body.kg));
  }
  for (const a of activities.filter(inPeriod)) {
    const t = activityType(a.typeId);
    add(a.typeId, t.icon, t.name, activityKcal(a, body.kg));
  }

  const parts: CaloriePart[] = [
    { key: 'base', icon: null, name: 'Your body, on a mostly sitting day', kcal: restingKcal(body) * BASE_FACTOR },
    { key: 'steps', icon: 'walk', name: 'Everyday steps', kcal: stepsKcal(perDay, body) },
    ...[...extra.values()].filter((p) => p.kcal >= 0.5).sort((a, b) => b.kcal - a.kcal || a.name.localeCompare(b.name)),
  ];
  const total = parts.reduce((n, p) => n + p.kcal, 0);
  return {
    total: roundTo(total, 50),
    low: roundTo(total * (1 - CALORIES_ERROR), 50),
    high: roundTo(total * (1 + CALORIES_ERROR), 50),
    parts,
    days,
    stepDays: inRange.length,
    todayOnly,
  };
}
