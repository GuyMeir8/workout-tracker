import { addDays, differenceInCalendarDays, parseISO } from 'date-fns';
import { activityType, formatDuration } from './activities';
import { toDateKey } from './dates';
import { countedSessions } from './progress';
import { formatSteps, liveSteps } from './steps';
import type { Activity, DateKey, Exercise, Session, Settings, Sex, StepsEntry, WorkoutTemplate } from './types';
import { workoutEnergy } from './workoutEnergy';

/*
 * Estimated energy use, built from separate parts so nothing counts twice.
 * Every part has its own likely error (about 1 standard deviation).
 *
 * 1. Resting: Mifflin-St Jeor. Within 10% of the measured value for 82% of
 *    people, so ±7.5%.
 * 2. Sitting and digesting: +25% of resting, WITHOUT any steps. From men who
 *    spent 24 h in a sealed room that measures energy, sitting except for
 *    prescribed walking and jogging (Ohkawara 2011, PMC3245484). Taking that
 *    walking and jogging off leaves 1.24, 1.32 and 1.21 x resting on the three
 *    days. ±6% of resting between people (Westerterp 2013, PMC3636460).
 * 3. Standing, chores and small movements, which a step counter misses: +15%
 *    of resting. FAO/WHO/UNU 2001 (table 5.1) gives 15% for personal care,
 *    cooking, housework and driving. Some of that is walking, but people
 *    measured in daily life use more, not less: about 33% was left over in the
 *    41 adults of Ohkawara 2011. The least certain part: ±12%.
 * 4. Steps: the extra cost of walking, without the steps of logged activities.
 * 5. Workouts (see workoutEnergy.ts) and activities: only what they add on top
 *    of resting.
 *
 * MET values: 2024 Compendium of Physical Activities (pacompendium.com),
 * lowered where a session is usually full of breaks (climbing, ball games).
 */

export interface Body {
  sex: Sex;
  heightCm: number;
  age: number;
  kg: number;
}

/** The formulas are made for adults. */
export const CALORIES_MIN_AGE = 18;
/** For a Friday or Saturday without steps, and for every day when none were ever logged. */
export const ASSUMED_STEPS = 5000;
const ASSUMED_STEPS_ERROR = 2500;

/** Shares of the resting burn, with their errors. */
const RESTING_ERR = 0.075;
const SITTING = { share: 0.25, err: 0.06 };
const CHORES = { share: 0.15, err: 0.12 };

/** Extra kcal per kg per km on the flat (ACSM: 0.1 and 0.2 ml O2 per kg per m). */
const WALK_KCAL = 0.5;
const RUN_KCAL = 1;
const WALK_ERR = 0.15;
const RUN_ERR = 0.1;
/** Everyday steps: walking cost, step length and step counting together. */
const STEPS_ERR = 0.25;
const RUN_STEPS_PER_MIN = 160;
const WALK_STEPS_PER_MIN = 110;
const BALL_STEPS_PER_MIN = 80;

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

/** METs with their likely error, also in METs. */
type Met = readonly [met: number, err: number];

/** By icon: the user's own activity types only have a name and an icon to go by. */
const ICON_MET: Record<string, Met> = {
  strength: [3.5, 1],
  run: [8, 1.5],
  walk: [3.5, 0.7],
  yoga: [2.3, 0.6],
  stretch: [2.3, 0.5],
  climb: [5, 1.5],
  bike: [6.8, 1.8],
  swim: [5.8, 1.5],
  ball: [6, 2],
  sail: [3, 1],
  snow: [5, 1.5],
  cardio: [5, 1.5],
};
const OTHER_MET: Met = [3.5, 1.5];

/**
 * Yoga by style. Iyengar was measured directly: 149.4 ± 50.7 kcal in 90 min at
 * 59.3 kg is 1.7 METs (Blank 2006, JEPonline 9(1):7-23). Its error is the
 * spread between people without the spread they already had at rest. Hatha:
 * 2.2-2.5 in two studies, 2.3 in the Compendium. Ashtanga: between a measured
 * beginners' class (2.5) and sun salutations (3.5). Yin: no measurement found;
 * from the resting and supported poses in Blank 2006.
 */
const YOGA_MET: [style: RegExp, met: Met][] = [
  [/\b[iya]\w*gar\b/, [149.4 / 59.3 / 1.5, 0.4]], // also "Iyangar", "Yiangar"
  [/\byin\b|restor/, [1.3, 0.3]],
  [/hatha/, [2.3, 0.4]],
  [/vinyasa|flow/, [2.7, 0.6]],
  [/ashtanga/, [3, 0.6]],
  [/power/, [4, 1]],
  [/stretch/, [2.3, 0.5]],
];

type ActivityLike = Pick<Activity, 'typeId' | 'durationSec' | 'data'>;

const kmOf = (a: ActivityLike) => {
  const km = Number(a.data.distanceKm);
  return Number.isFinite(km) && km > 0 ? km : null;
};

const styleOf = (a: ActivityLike) => (typeof a.data.style === 'string' ? a.data.style.trim() : '');

function metOf(a: ActivityLike): Met {
  const icon = activityType(a.typeId).icon;
  const yoga = icon === 'yoga' ? YOGA_MET.find(([style]) => style.test(styleOf(a).toLowerCase()))?.[1] : undefined;
  return yoga ?? ICON_MET[icon] ?? OTHER_MET;
}

/** Extra kcal of an activity on top of resting, and its likely error. */
export function activityEnergy(a: ActivityLike, kg: number): { kcal: number; error: number } {
  const icon = activityType(a.typeId).icon;
  const km = kmOf(a);
  if (km && icon === 'run') return { kcal: km * kg * RUN_KCAL, error: km * kg * RUN_KCAL * RUN_ERR };
  if (km && icon === 'walk') return { kcal: km * kg * WALK_KCAL, error: km * kg * WALK_KCAL * WALK_ERR };
  const [met, err] = metOf(a);
  const kgHours = (kg * a.durationSec) / 3600;
  return { kcal: (met - 1) * kgHours, error: err * kgHours };
}

/** Steps a logged run, walk or ball game already accounts for; 0 for other activities. */
export function activitySteps(a: ActivityLike, heightCm: number): number {
  const icon = activityType(a.typeId).icon;
  const km = kmOf(a);
  const min = a.durationSec / 60;
  // Running steps are about 1 m long; walking steps depend on height.
  if (icon === 'run') return min > 0 ? min * RUN_STEPS_PER_MIN : (km ?? 0) * 1000;
  if (icon === 'walk') return km ? km / stepsToKm(1, heightCm) : min * WALK_STEPS_PER_MIN;
  if (icon === 'ball') return min * BALL_STEPS_PER_MIN;
  return 0;
}

export interface CaloriePart {
  key: string;
  icon: string | null;
  name: string;
  /** What the number is based on, e.g. "3 workouts · 36 sets · 280 reps". */
  detail: string;
  /** Average kcal per day, and its likely error either way. */
  kcal: number;
  error: number;
}

export interface CalorieEstimate {
  /** Averages per day. */
  total: number;
  low: number;
  high: number;
  /** Likely error of the total: the errors of the parts together. */
  error: number;
  /** Body first, then steps, then workouts and activities, most first. */
  parts: CaloriePart[];
  /** Days averaged. */
  days: number;
  /** Days in the period with steps logged. */
  stepDays: number;
  /** Fridays and Saturdays without steps, counted as ASSUMED_STEPS. */
  assumedWeekendDays: number;
  /** Only today is available, so the day isn't complete yet. */
  todayOnly: boolean;
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;
/** Errors that have nothing to do with each other partly cancel out. */
const combine = (errors: number[]) => Math.sqrt(errors.reduce((n, e) => n + e * e, 0));
const mean = (v: number[]) => v.reduce((n, x) => n + x, 0) / v.length;
const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

/** Friday and Saturday: often no watch, so a day without an entry isn't like a weekday. */
const isWeekend = (date: DateKey) => [5, 6].includes(parseISO(date).getDay());

/**
 * Average everyday steps, without the steps of logged activities, and how far
 * off that may be because of days without an entry. A Friday or Saturday
 * without one counts as if ASSUMED_STEPS was typed in; other days get the
 * average of the logged Sundays to Thursdays.
 */
function averageDay(
  steps: readonly StepsEntry[],
  counted: ReadonlyMap<DateKey, number>,
  from: DateKey,
  to: DateKey,
): { steps: number; error: number; logged: number; assumedWeekend: number } {
  const own = (date: DateKey, n: number) => Math.max(0, n - (counted.get(date) ?? 0));
  const byDate = new Map(steps.map((e) => [e.date, own(e.date, e.steps)]));
  const weekdays = steps.filter((e) => e.date <= to && !isWeekend(e.date));
  const inPeriod = weekdays.filter((e) => e.date >= from);
  const pool = (inPeriod.length ? inPeriod : weekdays).map((e) => own(e.date, e.steps));

  let total = 0;
  let days = 0;
  let logged = 0;
  let assumedWeekend = 0;
  let missing = 0;
  for (let d = from; d <= to; d = toDateKey(addDays(parseISO(d), 1))) {
    days++;
    const entry = byDate.get(d);
    if (entry !== undefined) {
      logged++;
      total += entry;
    } else if (isWeekend(d)) {
      assumedWeekend++;
      total += own(d, ASSUMED_STEPS);
    } else {
      missing++;
      total += pool.length ? mean(pool) : own(d, ASSUMED_STEPS);
    }
  }

  // A wrong assumption is wrong on every day it is used, so it doesn't average out.
  const assumed = assumedWeekend + (pool.length ? 0 : missing);
  let averaged = 0;
  if (pool.length && missing) {
    const m = mean(pool);
    const spread =
      pool.length > 1 ? Math.sqrt(pool.reduce((n, x) => n + (x - m) ** 2, 0) / (pool.length - 1)) : m * 0.4;
    averaged = (missing / days) * spread * Math.sqrt(1 / pool.length + 1 / missing);
  }
  return {
    steps: total / days,
    error: combine([(assumed / days) * ASSUMED_STEPS_ERROR, averaged]),
    logged,
    assumedWeekend,
  };
}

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
  exercises: readonly Exercise[];
  templates: readonly WorkoutTemplate[];
  settings?: Pick<Settings, 'restTimerSec' | 'supersetRestSec'>;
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

  // Steps, without those of logged activities.
  const counted = new Map<DateKey, number>();
  for (const a of activities) counted.set(a.date, (counted.get(a.date) ?? 0) + activitySteps(a, body.heightCm));
  const perDay = averageDay(steps, counted, from, to);
  const walking = stepsKcal(perDay.steps, body);

  // Workouts, from every logged set.
  const activityById = new Map(activities.map((a) => [a.id, a]));
  const exerciseById = new Map(opts.exercises.map((e) => [e.id, e]));
  const warmupById = new Map(opts.templates.flatMap((t) => t.warmup).map((w) => [w.id, w]));
  const workouts = sessions.filter(inPeriod).map((s) =>
    workoutEnergy(s, body.kg, {
      exerciseById,
      warmupById,
      restSec: opts.settings?.restTimerSec,
      supersetRestSec: opts.settings?.supersetRestSec,
      runSec: activityById.get(`run-${s.id}`)?.durationSec,
    }),
  );
  const sum = (key: 'kcal' | 'error' | 'sets' | 'reps' | 'holdSec') => workouts.reduce((n, w) => n + w[key], 0);

  const extra: CaloriePart[] = [];
  if (workouts.length) {
    extra.push({
      key: 'strength',
      icon: 'strength',
      name: 'Resistance training',
      detail: [
        plural(workouts.length, 'workout'),
        plural(sum('sets'), 'set'),
        sum('reps') ? plural(sum('reps'), 'rep') : null,
        sum('holdSec') ? `${formatDuration(sum('holdSec'))} of holds` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      kcal: sum('kcal') / days,
      error: sum('error') / days,
    });
  }

  // Activities, by type. A wrong value is wrong every time, so errors add up within a type.
  const byType = new Map<string, Activity[]>();
  for (const a of activities.filter(inPeriod)) byType.set(a.typeId, [...(byType.get(a.typeId) ?? []), a]);
  for (const [typeId, list] of byType) {
    const t = activityType(typeId);
    const energy = list.map((a) => activityEnergy(a, body.kg));
    const styles = [...new Set(list.map(styleOf).filter(Boolean))];
    extra.push({
      key: typeId,
      icon: t.icon,
      name: t.name,
      detail: [plural(list.length, 'session'), formatDuration(list.reduce((n, a) => n + a.durationSec, 0)), ...styles].join(' · '),
      kcal: energy.reduce((n, e) => n + e.kcal, 0) / days,
      error: energy.reduce((n, e) => n + e.error, 0) / days,
    });
  }

  const resting = restingKcal(body);
  const parts: CaloriePart[] = [
    {
      key: 'resting',
      icon: null,
      name: 'Resting',
      detail: 'Keeping your body running, day and night',
      kcal: resting,
      error: resting * RESTING_ERR,
    },
    {
      key: 'sitting',
      icon: 'activity',
      name: 'Sitting and digesting food',
      detail: 'From lab measurements, with walking taken out',
      kcal: resting * SITTING.share,
      error: resting * combine([SITTING.err, SITTING.share * RESTING_ERR]),
    },
    {
      key: 'chores',
      icon: 'activity',
      name: 'Standing, chores, small movements',
      detail: 'Not in your steps; a typical amount',
      kcal: resting * CHORES.share,
      error: resting * combine([CHORES.err, CHORES.share * RESTING_ERR]),
    },
    {
      key: 'steps',
      icon: 'walk',
      name: 'Everyday steps',
      detail: `${formatSteps(roundTo(perDay.steps, 100))} a day, without those of logged activities`,
      kcal: walking,
      error: combine([walking * STEPS_ERR, stepsKcal(perDay.error, body)]),
    },
    ...extra.filter((p) => p.kcal >= 0.5).sort((a, b) => b.kcal - a.kcal || a.name.localeCompare(b.name)),
  ];
  const total = parts.reduce((n, p) => n + p.kcal, 0);
  // The first three parts share the resting burn, so its error counts once for all of them together.
  const error = combine([
    resting * (1 + SITTING.share + CHORES.share) * RESTING_ERR,
    resting * SITTING.err,
    resting * CHORES.err,
    ...parts.slice(3).map((p) => p.error),
  ]);
  return {
    total: roundTo(total, 50),
    low: roundTo(total - error, 50),
    high: roundTo(total + error, 50),
    error,
    parts,
    days,
    stepDays: perDay.logged,
    assumedWeekendDays: perDay.assumedWeekend,
    todayOnly,
  };
}
