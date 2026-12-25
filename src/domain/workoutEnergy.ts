import { DEFAULT_NEGATIVES, type Exercise, type ExerciseKind, type ID, type Session, type WarmupItem } from './types';
import { isSetLogged } from './session';
import { DEFAULT_SUPERSET_REST_SEC } from './superset';
import { parseWarmupAmount } from './warmup';

/*
 * Energy of a strength workout, from what was actually logged: every rep,
 * second held, side and warm-up item, by exercise. All values are what the
 * workout adds on top of sitting still.
 *
 * Measured, in kcal per rep for 66.1 kg men at 3 s up + 3 s down, including
 * the oxygen used to recover (Nakagata 2022, PMC9042340):
 *   push-up 0.77 ± 0.20, squat 0.50 ± 0.14, heel raise 0.13 ± 0.04.
 * Plank: 2.7-3.2 METs of oxygen, partly anaerobic (Huang 2023, PMC9806881).
 *
 * No per-rep measurements were found for the others. They are estimated from
 * the share of body weight lifted and how far, at the efficiency of the
 * measured push-up (6%) and squat (12%), and get a wider error.
 *
 * Check: the model gives 95 kcal for a 26.5 min session of six exercises that
 * was measured at 92.6 ± 16 (Nakagata 2018, PubMed 30587026); see the tests.
 */

const STUDY_KG = 66.1;

interface RepCost {
  match: RegExp;
  /** kcal per kg of body weight per slow rep (per side for one-sided exercises). */
  perRep: number;
  /** Likely error, as a share. */
  err: number;
}

/** First match wins, so special versions come before the plain ones. */
const REP_COSTS: RepCost[] = [
  { match: /scap/, perRep: 0.002, err: 0.5 },
  { match: /pull aparts?|face pulls?/, perRep: 0.0015, err: 0.5 },
  { match: /knee push ?ups?/, perRep: 0.008, err: 0.4 },
  { match: /(handstand|pike) push ?ups?/, perRep: 0.013, err: 0.45 },
  { match: /(push|press) ?ups?/, perRep: 0.77 / STUDY_KG, err: 0.3 },
  { match: /(pull|chin) ?ups?/, perRep: 0.015, err: 0.4 },
  { match: /\bdips?\b/, perRep: 0.0115, err: 0.4 },
  { match: /\brows?\b/, perRep: 0.009, err: 0.4 },
  { match: /pistol|shrimp|(single|one) leg(ged)? squat/, perRep: 0.0115, err: 0.4 },
  { match: /dead ?lift|\bs?rdl\b/, perRep: 0.005, err: 0.45 },
  { match: /air ?plane/, perRep: 0.0035, err: 0.5 },
  { match: /bird ?dog|dead ?bug/, perRep: 0.0025, err: 0.5 },
  { match: /lunge|split squat|step ?ups?/, perRep: 0.008, err: 0.4 },
  { match: /squat|sit to stand/, perRep: 0.5 / STUDY_KG, err: 0.3 },
  { match: /calf|(heel|toe) raise/, perRep: 0.13 / STUDY_KG, err: 0.35 },
  { match: /bridge|hip (lift|thrust)/, perRep: 0.0035, err: 0.45 },
  { match: /(leg|knee) (raise|lift)|toes to bar/, perRep: 0.005, err: 0.5 },
  { match: /crunch|(sit|curl) ?ups?/, perRep: 0.003, err: 0.45 },
];
/** Exercises the table doesn't know: a middle value. */
const UNKNOWN_REP = { perRep: 0.007, err: 0.6 };
/** Holds: 3.5 METs, so 2.5 above resting. In kcal per kg per second. */
const HOLD = { perSec: 2.5 / 3600, err: 0.4 };

/**
 * Normal reps are faster than the study's 6 s. Standing up from a chair costs
 * 0.26 kcal at 2 s and 0.37 at 6 s (PMC6473689), so x0.7; training reps are
 * in between.
 */
const TEMPO = 0.85;
/** Burn after the workout: 6-15% of its cost (LaForgia 2006); short sessions are at the low end. */
const AFTERBURN = 1.06;
/** Standing instead of sitting, kcal per minute (meta-analysis of 46 studies, Saeidifard 2018). */
const STANDING = { perMin: 0.15, err: 0.5 };
/** Light calisthenics (2024 Compendium, 02024), minus resting. */
const WARMUP = { met: 1.8, err: 0.4 };

const REP_SEC = 4;
const WARMUP_REP_SEC = 3;
const WARMUP_ITEM_SEC = 30;

const normalize = (name: string) => name.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Slow-rep cost and error for an exercise, by its name. */
export function repCost(name: string): { perRep: number; err: number; known: boolean } {
  const n = normalize(name);
  const hit = REP_COSTS.find((r) => r.match.test(n));
  return hit ? { perRep: hit.perRep, err: hit.err, known: true } : { ...UNKNOWN_REP, known: false };
}

/** kcal of one set's worth of reps or seconds, and its likely error. */
export function setKcal(name: string, kind: ExerciseKind, amount: number, kg: number): { kcal: number; error: number } {
  const c = kind === 'hold' ? { per: HOLD.perSec, err: HOLD.err } : { per: repCost(name).perRep * TEMPO, err: repCost(name).err };
  const kcal = c.per * amount * kg * AFTERBURN;
  return { kcal, error: kcal * c.err };
}

export interface WorkoutContext {
  exerciseById: ReadonlyMap<ID, Pick<Exercise, 'name' | 'kind' | 'negatives'>>;
  warmupById?: ReadonlyMap<ID, Pick<WarmupItem, 'detail'>>;
  /** Rest between sets, from Settings: used when the workout's own times can't be right. */
  restSec?: number;
  supersetRestSec?: number;
  /** The run on the workout's Run card, which is counted as a run. */
  runSec?: number;
}

export interface WorkoutEnergy {
  kcal: number;
  error: number;
  sets: number;
  reps: number;
  holdSec: number;
  /** Length without the run. */
  minutes: number;
}

export function workoutEnergy(s: Session, kg: number, ctx: WorkoutContext): WorkoutEnergy {
  const out: WorkoutEnergy = { kcal: 0, error: 0, sets: 0, reps: 0, holdSec: 0, minutes: 0 };
  // Errors are added up, not averaged out: a wrong cost per rep is wrong in every set.
  const add = (kcal: number, error: number) => {
    out.kcal += kcal;
    out.error += error;
  };
  let workSec = 0;
  let restSec = 0;

  s.exercises.forEach((row, i) => {
    const ex = ctx.exerciseById.get(row.exerciseId);
    const kind = ex?.kind ?? 'reps';
    const short = s.exercises[i + 1]?.supersetWithPrev;
    for (const set of row.sets) {
      if (!isSetLogged(set)) continue;
      const negatives = kind === 'reps' ? (set.negatives ?? 0) : 0;
      const amount = (set.value ?? 0) + (set.left ?? 0) + (set.right ?? 0);
      // A slow negative is counted like a full rep.
      const e = setKcal(ex?.name ?? '', kind, amount + negatives, kg);
      add(e.kcal, e.error);
      out.sets += 1;
      if (kind === 'hold') out.holdSec += amount;
      else out.reps += amount + negatives;
      const neg = ex?.negatives ?? DEFAULT_NEGATIVES;
      workSec += amount * (kind === 'hold' ? 1 : REP_SEC) + negatives * (neg.upSec + neg.downSec);
      restSec += short ? (ctx.supersetRestSec ?? DEFAULT_SUPERSET_REST_SEC) : (ctx.restSec ?? 120);
    }
  });

  const warmupSec = s.warmupDone.reduce((sec, id) => {
    const a = parseWarmupAmount(ctx.warmupById?.get(id)?.detail);
    const one = a.value === null ? WARMUP_ITEM_SEC : a.value * (a.unit === 'sec' ? 1 : WARMUP_REP_SEC);
    return sec + one * (a.perSide ? 2 : 1);
  }, 0);
  const warmup = (WARMUP.met * kg * warmupSec) / 3600;
  add(warmup, warmup * WARMUP.err);

  // Rest is on your feet instead of sitting; recovering from the sets is already in the cost per rep.
  const activeMin = (workSec + warmupSec) / 60;
  const measured = s.finishedAt
    ? (Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60_000 - (ctx.runSec ?? 0) / 60
    : NaN;
  out.minutes = measured >= Math.max(5, activeMin) && measured <= 180 ? measured : activeMin + restSec / 60;
  const standing = STANDING.perMin * out.minutes;
  add(standing, standing * STANDING.err);
  return out;
}
