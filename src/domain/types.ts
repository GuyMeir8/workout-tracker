/**
 * Core data model.
 *
 * Every stored record has a string UUID, ISO timestamps and an optional
 * soft-delete marker, so a sync backend can be added later without
 * reshaping the data.
 */

export type ID = string;

/** Calendar date in local time, formatted `YYYY-MM-DD`. */
export type DateKey = string;

/** ISO 8601 timestamp, e.g. `2026-12-18T05:42:10.000Z`. */
export type Timestamp = string;

export interface Entity {
  id: ID;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** Set when the record is deleted; kept so deletions can sync later. */
  deletedAt?: Timestamp | null;
}

// ---------------------------------------------------------------------------
// Exercises
// ---------------------------------------------------------------------------

/** `reps` counts repetitions; `hold` counts seconds. */
export type ExerciseKind = 'reps' | 'hold';

export interface Exercise extends Entity {
  name: string;
  kind: ExerciseKind;
  /** Done per side: left and right are logged separately. */
  unilateral: boolean;
  /** Progression step: reps or seconds added when a target is hit. */
  step: number;
  notes?: string;
  /** Hidden from pickers, history kept. */
  archived: boolean;
  /**
   * Superset training: sets also have negatives (slow lowering reps), with a
   * guided countdown. Only for reps exercises done with both sides together.
   */
  negatives?: NegativesConfig | null;
}

export interface NegativesConfig {
  /** Most negatives per set: past this, a real rep is added and negatives go back to 0. */
  max: number;
  /** Seconds to get to the top before each negative. */
  upSec: number;
  /** Seconds to lower. */
  downSec: number;
}

export const DEFAULT_NEGATIVES: NegativesConfig = { max: 4, upSec: 5, downSec: 15 };

export const DEFAULT_STEP: Record<ExerciseKind, number> = {
  reps: 1,
  hold: 5,
};

// ---------------------------------------------------------------------------
// Workout templates
// ---------------------------------------------------------------------------

/** One warm-up line, e.g. "Arm circles" + "30 s". */
export interface WarmupItem {
  id: ID;
  label: string;
  detail?: string;
}

export interface TemplateExercise {
  id: ID;
  exerciseId: ID;
  /**
   * Target value per set (reps or seconds). The number of planned sets is
   * `target.length`. For unilateral exercises it applies to each side.
   */
  target: number[];
  /** Negatives per set, next to `target` (exercises with negatives only). */
  negatives?: number[];
  /** Superset training: done together with the exercise above it. */
  supersetWithPrev?: boolean;
}

export interface WorkoutTemplate extends Entity {
  /** Short code shown in the rotation, e.g. "A". */
  code: string;
  /** Descriptive name, e.g. "Push". */
  name: string;
  warmup: WarmupItem[];
  exercises: TemplateExercise[];
  /** Superset training: the workout starts with a run, logged on the workout screen. */
  startWithRun?: boolean;
}

// ---------------------------------------------------------------------------
// Sessions (strength workouts)
// ---------------------------------------------------------------------------

/**
 * A logged set. A value of `null` means "not done yet".
 * Bilateral exercises use `value`; unilateral ones use `left` and `right`.
 */
export interface SetEntry {
  id: ID;
  value?: number | null;
  left?: number | null;
  right?: number | null;
  /** Negatives done in this set (exercises with negatives only). */
  negatives?: number | null;
}

export interface SessionExercise {
  id: ID;
  exerciseId: ID;
  /** The template row this came from; absent if added for this session only. */
  templateExerciseId?: ID;
  /** Set if this exercise replaced another one for this session only. */
  swappedFromExerciseId?: ID;
  /** Target in effect when the session was logged (kept for charts). */
  target: number[];
  sets: SetEntry[];
  notes?: string;
  /** Negatives target per set, copied from the workout plan. */
  negatives?: number[];
  /** Done together with the exercise above it (superset). */
  supersetWithPrev?: boolean;
}

export type SessionStatus = 'in_progress' | 'completed';

export interface Session extends Entity {
  date: DateKey;
  templateId: ID;
  status: SessionStatus;
  startedAt: Timestamp;
  finishedAt?: Timestamp | null;
  /** Warm-up item ids that were ticked off. */
  warmupDone: ID[];
  exercises: SessionExercise[];
  notes?: string;
  /** Rate of perceived exertion, 1–10. */
  rpe?: number | null;
  /** Set once the end-of-workout review saved (or skipped) the next targets. */
  reviewedAt?: Timestamp | null;
}

// ---------------------------------------------------------------------------
// Other activities and body weight
// ---------------------------------------------------------------------------

/**
 * A non-strength activity. `typeId` refers to an activity type defined in
 * code (running, yoga, ...); type-specific values live in `data` so new
 * types need no schema change.
 */
export interface Activity extends Entity {
  date: DateKey;
  typeId: string;
  durationSec: number;
  data: Record<string, number | string>;
  notes?: string;
}

/** An activity type the user made, e.g. "Bouldering". */
export interface CustomActivityType {
  id: ID;
  name: string;
  /** Icon key, see components/activityIcons. */
  icon: string;
  /** Log a distance (km) and show the pace. */
  distance: boolean;
}

export interface WeightEntry extends Entity {
  /** One entry per day; a second entry on the same day replaces the first. */
  date: DateKey;
  kg: number;
}

/** A day's step count, typed in from the phone or watch. One entry per day. */
export interface StepsEntry extends Entity {
  date: DateKey;
  steps: number;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type Theme = 'dark' | 'light';

/** 0 = Sunday ... 6 = Saturday (same as `Date.getDay()`). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Sex = 'male' | 'female';

/** An age and the day it was typed in, so it can go up by itself. */
export interface AgeEntry {
  years: number;
  on: DateKey;
}

export interface Settings {
  id: 'settings';
  /** Template ids in rotation order, without duplicates. */
  rotation: ID[];
  trainingDays: Weekday[];
  restTimerSec: number;
  /** Start the rest timer automatically after each set (default on). */
  restTimerAuto?: boolean;
  theme: Theme;
  /** Running progress: distances to compare times on, and the start of the longest-run period. */
  running?: { distances: number[]; longestSince: DateKey | null; /** Distance last looked at. */ selected?: number };
  /** Cards on the Today screen, in order: 'strength' or an activity type id. Default: strength + yoga. */
  todayCards?: string[];
  /** The user's own activity types, e.g. Bouldering. Kept after their card is removed, for history. */
  customActivities?: CustomActivityType[];
  /** Superset training options: run first, supersets, negatives (off by default). */
  supersetTraining?: boolean;
  /** Short rest between the exercises of a superset (default 30 s). */
  supersetRestSec?: number;
  /** About you (all optional). */
  sex?: Sex;
  heightCm?: number;
  age?: AgeEntry;
  updatedAt: Timestamp;
}
