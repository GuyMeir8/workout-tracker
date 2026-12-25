import { describe, expect, it } from 'vitest';
import type { Exercise, ExerciseKind, Session, SetEntry } from './types';
import { buildSeed } from '../db/seed';
import { repCost, setKcal, workoutEnergy } from './workoutEnergy';

const ex = (name: string, kind: ExerciseKind = 'reps', negatives: Exercise['negatives'] = null) => ({ name, kind, negatives });
const session = (rows: [id: string, sets: Omit<SetEntry, 'id'>[]][], min: number | null = 40, extra: Partial<Session> = {}): Session => ({
  id: 's', createdAt: '', updatedAt: '', date: '2026-12-22', templateId: 't', status: 'completed', warmupDone: [],
  startedAt: '2026-12-22T08:00:00.000Z',
  finishedAt: min === null ? null : new Date(Date.parse('2026-12-22T08:00:00.000Z') + min * 60_000).toISOString(),
  exercises: rows.map(([id, sets]) => ({ id: `row-${id}`, exerciseId: id, target: [], sets: sets.map((s, i) => ({ id: `${id}${i}`, ...s })) })),
  ...extra,
});
const exerciseById = new Map([
  ['push', ex('Push-ups')],
  ['pull', ex('Pull-ups', 'reps', { max: 4, upSec: 5, downSec: 15 })],
  ['pistol', ex('Pistol squat')],
  ['side', ex('Side plank', 'hold')],
]);
const standing = (min: number) => 0.15 * min;

describe('cost per rep', () => {
  it('uses the lab values for the measured exercises', () => {
    expect(repCost('Push-ups').perRep * 66.1).toBeCloseTo(0.77);
    expect(repCost('Squats').perRep * 66.1).toBeCloseTo(0.5);
    expect(repCost('Calf raises').perRep * 66.1).toBeCloseTo(0.13);
  });

  it('tells special versions apart from the plain ones', () => {
    expect(repCost('Scapula push-ups').perRep).toBeLessThan(repCost('Push-ups').perRep / 3);
    expect(repCost('Knee push ups').perRep).toBeLessThan(repCost('Pushups').perRep);
    expect(repCost('Pistol squat').perRep).toBeGreaterThan(repCost('Bodyweight squats').perRep);
    expect(repCost('Single-leg squat')).toEqual(repCost('Pistol squat'));
    expect(repCost('Chin-ups')).toEqual(repCost('pull ups'));
  });

  it('knows every starter exercise, and is less sure about the others', () => {
    for (const e of buildSeed().exercises) if (e.kind === 'reps') expect(repCost(e.name).known, e.name).toBe(true);
    expect(repCost('Something new').known).toBe(false);
    expect(repCost('Something new').err).toBeGreaterThan(repCost('Dips').err);
  });

  it('matches a whole workout measured in a lab', () => {
    // Nakagata 2018: 63 kg men, 3 x 10 slow reps of six exercises in 26.5 min: 92.6 ± 16 kcal including resting.
    const names = ['Squat', 'Push-up', 'Lunge', 'Heel raise', 'Hip lift', 'Crunch'];
    const net = names.reduce((n, x) => n + repCost(x).perRep * 30 * 63, 0);
    expect(Math.abs(net + (63 * 26.5) / 60 - 92.6)).toBeLessThan(8);
  });
});

describe('workout', () => {
  it('counts every rep, both sides and holds', () => {
    const e = workoutEnergy(
      session([
        ['push', [{ value: 10 }, { value: 8 }, {}]],
        ['pistol', [{ left: 5, right: 4 }]],
        ['side', [{ left: 30, right: 30 }]],
      ]),
      75,
      { exerciseById },
    );
    expect(e).toMatchObject({ sets: 4, reps: 27, holdSec: 60, minutes: 40 });
    const sets = setKcal('Push-ups', 'reps', 18, 75).kcal + setKcal('Pistol squat', 'reps', 9, 75).kcal + setKcal('Side plank', 'hold', 60, 75).kcal;
    expect(e.kcal).toBeCloseTo(sets + standing(40));
    expect(e.error).toBeGreaterThan(0);
    expect(e.error).toBeLessThan(e.kcal);
  });

  it('counts a negative like a rep', () => {
    const plain = workoutEnergy(session([['pull', [{ value: 5 }]]]), 75, { exerciseById });
    const neg = workoutEnergy(session([['pull', [{ value: 3, negatives: 2 }]]]), 75, { exerciseById });
    expect(neg.kcal).toBeCloseTo(plain.kcal);
  });

  it('barely changes with a longer rest', () => {
    const rows: Parameters<typeof session>[0] = [['push', [{ value: 10 }, { value: 10 }, { value: 10 }]]];
    const short = workoutEnergy(session(rows, 20), 75, { exerciseById }).kcal;
    const long = workoutEnergy(session(rows, 40), 75, { exerciseById }).kcal;
    expect(long - short).toBeCloseTo(3);
  });

  it('takes off the run, and uses the rest timer when the times cannot be right', () => {
    const rows: Parameters<typeof session>[0] = [['push', [{ value: 15 }, { value: 15 }]]];
    const min = (m: number | null, ctx = {}) => workoutEnergy(session(rows, m), 75, { exerciseById, ...ctx }).minutes;
    expect(min(60, { runSec: 1200 })).toBe(40);
    expect(min(600, { restSec: 90 })).toBeCloseTo(5); // 30 reps x 4 s + 2 x 90 s
    expect(min(null, { restSec: 120 })).toBeCloseTo(6);
    expect(min(1, { restSec: 120 })).toBeCloseTo(6);
  });

  it('adds the warm-up that was ticked off', () => {
    const warmupById = new Map([['a', { detail: '30 s' }], ['b', { detail: '10 reps / side' }]]);
    const s = (warmupDone: string[]) => session([['push', [{ value: 5 }]]], 30, { warmupDone });
    const kcal = (done: string[]) => workoutEnergy(s(done), 75, { exerciseById, warmupById }).kcal;
    expect(kcal(['a', 'b']) - kcal([])).toBeCloseTo((1.8 * 75 * 90) / 3600);
  });

  it('still counts an exercise that no longer exists', () => {
    expect(workoutEnergy(session([['gone', [{ value: 10 }]]]), 75, { exerciseById }).kcal).toBeGreaterThan(standing(40));
  });
});
