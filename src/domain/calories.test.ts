import { afterEach, describe, expect, it } from 'vitest';
import { registerCustomActivityTypes } from './activities';
import { activityEnergy, activitySteps, estimateCalories, restingKcal, stepsKcal, type Body } from './calories';
import type { Activity, Exercise, Session, StepsEntry } from './types';
import { workoutEnergy } from './workoutEnergy';

const man: Body = { sex: 'male', heightCm: 178, age: 30, kg: 75 };
const woman: Body = { sex: 'female', heightCm: 165, age: 30, kg: 60 };
const stamp = { createdAt: '', updatedAt: '' };
const today = '2026-12-23';

const pushups: Exercise = { id: 'x', name: 'Push-ups', kind: 'reps', unilateral: false, step: 1, archived: false, ...stamp };
const steps = (date: string, n: number): StepsEntry => ({ id: `steps-${date}`, date, steps: n, ...stamp });
const act = (date: string, typeId: string, min: number, data: Activity['data'] = {}, id = `${typeId}-${date}`): Activity => ({
  id, date, typeId, durationSec: min * 60, data, ...stamp,
});
const workout = (id: string, date: string, min: number, sets = 9, reps = 12): Session => ({
  id, date, templateId: 't', status: 'completed', warmupDone: [], ...stamp,
  startedAt: `${date}T08:00:00.000Z`,
  finishedAt: new Date(Date.parse(`${date}T08:00:00.000Z`) + min * 60_000).toISOString(),
  exercises: [{ id: 'e', exerciseId: 'x', target: [], sets: Array.from({ length: sets }, (_, i) => ({ id: `s${i}`, value: reps })) }],
});
const estimate = (o: Partial<Parameters<typeof estimateCalories>[0]> = {}) =>
  estimateCalories({ body: man, sessions: [], activities: [], steps: [], exercises: [pushups], templates: [], from: '2026-12-16', today, ...o });
const part = (e: ReturnType<typeof estimate>, key: string) => e.parts.find((p) => p.key === key);
const kcal = (e: ReturnType<typeof estimate>, key: string) => part(e, key)?.kcal ?? 0;

afterEach(() => registerCustomActivityTypes([]));

describe('against published measurements', () => {
  it('uses Mifflin-St Jeor for the resting burn', () => {
    expect(restingKcal(man)).toBeCloseTo(1717.5);
    expect(restingKcal(woman)).toBeCloseTo(1320.25);
  });

  it('matches 24 hours in an energy-measuring room without counting steps twice', () => {
    // Ohkawara 2011: 64.5 kg men who sat all day except for this walking and jogging.
    const men: Body = { sex: 'male', heightCm: 168.1, age: 24.7, kg: 64.5 };
    for (const [measured, walkKm, runKm] of [[2228, 4.4, 2], [2816, 19.8, 2], [2813, 10, 8]]) {
      const e = estimate({ body: men });
      const total =
        kcal(e, 'resting') + kcal(e, 'sitting') +
        activityEnergy(act(today, 'walk', 60, { distanceKm: walkKm }), men.kg).kcal +
        activityEnergy(act(today, 'run', 15, { distanceKm: runKm }), men.kg).kcal;
      expect(Math.abs(total / measured - 1)).toBeLessThan(0.05);
    }
  });

  it('matches the measured Iyengar practice', () => {
    // Blank 2006: 149.4 kcal in 90 min at 59.3 kg, including resting.
    const e = activityEnergy(act(today, 'yoga', 90, { style: 'Iyengar' }), 59.3);
    expect(e.kcal + 59.3 * 1.5).toBeCloseTo(149.4);
  });

  it('has the 2023 reference equations for daily burn within its likely error', () => {
    const inactive = 753.07 - 10.83 * 30 + 6.5 * 178 + 14.1 * 75;
    const lowActive = 581.47 - 10.83 * 30 + 8.3 * 178 + 14.94 * 75;
    const quiet = estimate({ steps: [steps('2026-12-22', 5000)] });
    const active = estimate({ steps: [steps('2026-12-22', 8000)], sessions: [workout('a', '2026-12-22', 45)] });
    expect(Math.abs(quiet.total - inactive)).toBeLessThan(quiet.error);
    expect(Math.abs(active.total - lowActive)).toBeLessThan(active.error);
  });
});

describe('activities', () => {
  it('counts only what an activity adds on top of resting', () => {
    expect(activityEnergy(act(today, 'run', 30, { distanceKm: 5 }), 75).kcal).toBeCloseTo(375);
    expect(activityEnergy(act(today, 'walk', 60, { distanceKm: 5 }), 75).kcal).toBeCloseTo(187.5);
    expect(activityEnergy(act(today, 'yoga', 60, { style: 'Hatha' }), 75).kcal).toBeCloseTo(97.5);
    expect(activityEnergy(act(today, 'yoga', 60, { style: 'Power' }), 75).kcal).toBeCloseTo(225);
    expect(activityEnergy(act(today, 'yoga', 0), 75).kcal).toBe(0);
  });

  it('recognises Iyengar however it is spelled', () => {
    const k = (style?: string) => activityEnergy(act(today, 'yoga', 60, style ? { style } : {}), 75).kcal;
    for (const s of ['iyengar', 'Iyengar yoga', 'Yiangar', 'Iyangar', ' IYENGAR ']) expect(k(s), s).toBeCloseTo(k('Iyengar'));
    expect(k('Iyengar')).toBeLessThan(k());
    expect(k('Yin')).toBeLessThan(k('Iyengar'));
  });

  it('knows which steps an activity already accounts for', () => {
    registerCustomActivityTypes([{ id: 'c1', name: 'Football', icon: 'ball', distance: false }]);
    expect(activitySteps(act(today, 'run', 30, { distanceKm: 5 }), 178)).toBe(4800);
    expect(activitySteps(act(today, 'c1', 60), 178)).toBe(4800);
    expect(activitySteps(act(today, 'yoga', 60), 178)).toBe(0);
  });
});

describe('daily average', () => {
  it('leaves out today and the time before the first log', () => {
    const e = estimate({ from: '2025-12-24', steps: [steps('2026-12-20', 8000), steps(today, 100)] });
    expect(e).toMatchObject({ days: 3, stepDays: 1, todayOnly: false });
    expect(kcal(e, 'steps')).toBeCloseTo(stepsKcal(8000, man));
  });

  it('uses today when nothing older is logged', () => {
    expect(estimate({ steps: [steps(today, 3000)] })).toMatchObject({ days: 1, stepDays: 1, todayOnly: true });
    const empty = estimate();
    expect(empty).toMatchObject({ days: 1, stepDays: 0, todayOnly: true });
    expect(kcal(empty, 'steps')).toBeCloseTo(stepsKcal(5000, man));
    expect(part(empty, 'strength')).toBeUndefined();
  });

  it('spreads workouts over all days and does not count a run twice', () => {
    const run = act('2026-12-22', 'run', 20, { distanceKm: 3 }, 'run-w');
    const w = workout('w', '2026-12-22', 65);
    const e = estimate({
      sessions: [w],
      activities: [run, { ...act('2026-12-21', 'run', 60), deletedAt: 'x' }],
      steps: [steps('2026-12-19', 6000), steps('2026-12-20', 6000), steps('2026-12-22', 9200)],
    });
    expect(e.days).toBe(4);
    expect(kcal(e, 'run')).toBeCloseTo((3 * 75) / 4);
    const alone = workoutEnergy(w, 75, { exerciseById: new Map([['x', pushups]]), runSec: 1200 });
    expect(alone.minutes).toBe(45);
    expect(kcal(e, 'strength')).toBeCloseTo(alone.kcal / 4);
    expect(part(e, 'strength')?.detail).toBe('1 workout · 9 sets · 108 reps');
    expect(kcal(e, 'steps')).toBeCloseTo(stepsKcal(6000, man)); // 9,200 minus the run's 3,200
  });
});

describe('Fridays and Saturdays without steps', () => {
  // Thursday 17 to Tuesday 22 December 2026; the 18th and 19th are Friday and Saturday.
  const week = [steps('2026-12-17', 10000), steps('2026-12-20', 8000), steps('2026-12-22', 9000)];

  it('counts them as 5,000, and other missing days as the weekday average', () => {
    const e = estimate({ steps: week });
    expect(e).toMatchObject({ days: 6, stepDays: 3, assumedWeekendDays: 2 });
    // Monday the 21st: the average of 10,000, 8,000 and 9,000.
    expect(kcal(e, 'steps')).toBeCloseTo(stepsKcal((10000 + 5000 + 5000 + 8000 + 9000 + 9000) / 6, man));
  });

  it('uses the real number when there is one, without changing the weekday average', () => {
    const e = estimate({ steps: [...week, steps('2026-12-19', 14000)] });
    expect(e).toMatchObject({ stepDays: 4, assumedWeekendDays: 1 });
    expect(kcal(e, 'steps')).toBeCloseTo(stepsKcal((10000 + 5000 + 14000 + 8000 + 9000 + 9000) / 6, man));
  });

  it('takes the steps of a logged run off the 5,000', () => {
    const run = act('2026-12-19', 'run', 20, { distanceKm: 3 }); // 3,200 steps
    const e = estimate({ steps: week, activities: [run] });
    expect(kcal(e, 'steps')).toBeCloseTo(stepsKcal((10000 + 5000 + 1800 + 8000 + 9000 + 9000) / 6, man));
  });
});

describe('likely error', () => {
  it('gives every part its own, and the total less than their sum but more than the largest', () => {
    const e = estimate({
      steps: [steps('2026-12-21', 4000), steps('2026-12-22', 9000)],
      sessions: [workout('w', '2026-12-22', 45)],
      activities: [act('2026-12-21', 'yoga', 60, { style: 'Iyengar' })],
    });
    expect(e.parts.map((p) => p.key)).toEqual(['resting', 'sitting', 'chores', 'steps', 'strength', 'yoga']);
    for (const p of e.parts) expect(p.error, p.key).toBeGreaterThan(0);
    const errors = e.parts.map((p) => p.error);
    expect(e.error).toBeGreaterThan(Math.max(...errors));
    expect(e.error).toBeLessThan(errors.reduce((a, b) => a + b, 0));
    expect(e.low).toBeLessThan(e.total);
    expect(e.high).toBeGreaterThan(e.total);
  });

  it('is larger for steps when days are missing, and largest when none were ever logged', () => {
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']; // Monday to Thursday
    const estimate4 = (s: StepsEntry[]) => estimate({ from: days[0], today: '2026-12-18', steps: s });
    const all = estimate4(days.map((d, i) => steps(d, 6000 + 2000 * (i % 2))));
    const some = estimate4([steps(days[0], 6000), steps(days[1], 8000)]);
    expect(part(some, 'steps')!.kcal).toBeCloseTo(part(all, 'steps')!.kcal);
    expect(part(some, 'steps')!.error).toBeGreaterThan(part(all, 'steps')!.error);
    const none = part(estimate(), 'steps')!;
    expect(none.error / none.kcal).toBeGreaterThan(part(some, 'steps')!.error / part(some, 'steps')!.kcal);
  });
});
