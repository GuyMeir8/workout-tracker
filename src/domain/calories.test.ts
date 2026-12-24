import { describe, expect, it } from 'vitest';
import { activityKcal, activitySteps, estimateCalories, restingKcal, stepsKcal, workoutMinutes, type Body } from './calories';
import type { Activity, Session, StepsEntry } from './types';

const man: Body = { sex: 'male', heightCm: 178, age: 30, kg: 75 };
const woman: Body = { sex: 'female', heightCm: 165, age: 30, kg: 60 };
const stamp = { createdAt: '', updatedAt: '' };
const today = '2026-12-23';

const steps = (date: string, n: number): StepsEntry => ({ id: `steps-${date}`, date, steps: n, ...stamp });
const act = (date: string, typeId: string, min: number, data: Activity['data'] = {}, id = `${typeId}-${date}`): Activity => ({
  id, date, typeId, durationSec: min * 60, data, ...stamp,
});
const workout = (id: string, date: string, min: number): Session => ({
  id, date, templateId: 't', status: 'completed', warmupDone: [], ...stamp,
  startedAt: `${date}T08:00:00.000Z`,
  finishedAt: new Date(Date.parse(`${date}T08:00:00.000Z`) + min * 60_000).toISOString(),
  exercises: [{ id: 'e', exerciseId: 'x', target: [5], sets: [{ id: 's', value: 5 }] }],
});
const estimate = (o: Partial<Parameters<typeof estimateCalories>[0]> = {}) =>
  estimateCalories({ body: man, sessions: [], activities: [], steps: [], from: '2026-12-16', today, ...o });
const part = (e: ReturnType<typeof estimate>, key: string) => e.parts.find((p) => p.key === key)?.kcal ?? 0;

describe('calorie formulas', () => {
  it('uses Mifflin-St Jeor for the resting burn', () => {
    expect(restingKcal(man)).toBeCloseTo(1717.5);
    expect(restingKcal(woman)).toBeCloseTo(1320.25);
  });

  it('lands near the 2023 reference equations for the same people', () => {
    // Inactive adults, compared with a day of 5,000 steps and no training.
    const menInactive = 753.07 - 10.83 * 30 + 6.5 * 178 + 14.1 * 75;
    // Lightly active adults, compared with 8,000 steps and a 45 min workout.
    const menLow = 581.47 - 10.83 * 30 + 8.3 * 178 + 14.94 * 75;
    const quiet = estimate({ steps: [steps('2026-12-22', 5000)] }).total;
    const active = estimate({ steps: [steps('2026-12-22', 8000)], sessions: [workout('a', '2026-12-22', 45)] }).total;
    expect(Math.abs(quiet / menInactive - 1)).toBeLessThan(0.05);
    expect(Math.abs(active / menLow - 1)).toBeLessThan(0.05);
  });

  it('counts only what an activity adds on top of resting', () => {
    expect(activityKcal(act(today, 'run', 30, { distanceKm: 5 }), 75)).toBeCloseTo(375);
    expect(activityKcal(act(today, 'walk', 60, { distanceKm: 5 }), 75)).toBeCloseTo(187.5);
    expect(activityKcal(act(today, 'yoga', 60, { style: 'Hatha' }), 75)).toBeCloseTo(97.5);
    expect(activityKcal(act(today, 'yoga', 60, { style: 'Power' }), 75)).toBeCloseTo(225);
    expect(activityKcal(act(today, 'yoga', 0), 75)).toBe(0);
    expect(activitySteps(act(today, 'run', 30, { distanceKm: 5 }), 178)).toBe(4800);
    expect(activitySteps(act(today, 'yoga', 60), 178)).toBe(0);
  });

  it('replaces workout times that cannot be right', () => {
    expect(workoutMinutes(workout('a', today, 60))).toBe(60);
    expect(workoutMinutes(workout('a', today, 60), 20 * 60)).toBe(40);
    expect(workoutMinutes(workout('a', today, 600))).toBe(45);
    expect(workoutMinutes(workout('a', today, 1))).toBe(45);
    expect(workoutMinutes({ startedAt: `${today}T08:00:00.000Z`, finishedAt: null })).toBe(45);
  });
});

describe('daily average', () => {
  it('leaves out today and the time before the first log', () => {
    const e = estimate({ from: '2025-12-24', steps: [steps('2026-12-20', 8000), steps(today, 100)] });
    expect(e).toMatchObject({ days: 3, stepDays: 1, todayOnly: false });
    expect(part(e, 'steps')).toBeCloseTo(stepsKcal(8000, man));
  });

  it('uses today when nothing older is logged', () => {
    expect(estimate({ steps: [steps(today, 3000)] })).toMatchObject({ days: 1, stepDays: 1, todayOnly: true });
    const empty = estimate();
    expect(empty).toMatchObject({ days: 1, stepDays: 0, todayOnly: true });
    expect(part(empty, 'steps')).toBeCloseTo(stepsKcal(5000, man));
  });

  it('spreads workouts over all days and does not count a run twice', () => {
    const run = act('2026-12-22', 'run', 20, { distanceKm: 3 }, 'run-w');
    const e = estimate({
      sessions: [workout('w', '2026-12-22', 65)],
      activities: [run, { ...act('2026-12-21', 'run', 60), deletedAt: 'x' }],
      steps: [steps('2026-12-19', 6000), steps('2026-12-22', 9200)],
    });
    expect(e.days).toBe(4);
    expect(part(e, 'run')).toBeCloseTo((3 * 75) / 4);
    expect(part(e, 'strength')).toBeCloseTo((2.5 * 75 * 0.75) / 4); // 65 min minus the 20 min run
    expect(part(e, 'steps')).toBeCloseTo(stepsKcal(6000, man)); // 9,200 minus the run's 3,200
    expect(e.low).toBeLessThan(e.total);
    expect(e.high).toBeGreaterThan(e.total);
  });
});
