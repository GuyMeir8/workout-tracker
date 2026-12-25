import { db } from './db';
import { newId, nowIso } from '../domain/ids';
import { weightId } from '../domain/weight';
import { stepsId } from '../domain/steps';
import { shownActivities } from '../domain/activities';
import type { Activity, DateKey, ID } from '../domain/types';

export type ActivityInput = Pick<Activity, 'date' | 'typeId' | 'durationSec' | 'data' | 'notes'>;

/** Every activity the app shows. */
export async function loadActivities(): Promise<Activity[]> {
  return shownActivities(await db.activities.toArray());
}

/** Creates (no id) or updates an activity; returns its id. */
export async function saveActivity(input: ActivityInput, id?: ID): Promise<ID> {
  const now = nowIso();
  if (id) {
    const old = await db.activities.get(id);
    if (old) {
      await db.activities.put({ ...old, ...input, updatedAt: now });
      return id;
    }
  }
  const newOne: Activity = { id: newId(), createdAt: now, updatedAt: now, deletedAt: null, ...input };
  await db.activities.put(newOne);
  return newOne.id;
}

/** Soft delete, so the deletion syncs to other phones. */
export function deleteActivity(id: ID) {
  return db.activities.update(id, { deletedAt: nowIso() });
}

/** Saves the weight for a day (replacing that day's entry). Moving an entry to another date removes the old one. */
export async function saveWeight(date: DateKey, kg: number, previousDate?: DateKey): Promise<void> {
  const now = nowIso();
  await db.transaction('rw', db.weights, async () => {
    if (previousDate && previousDate !== date) await db.weights.update(weightId(previousDate), { deletedAt: now });
    const old = await db.weights.get(weightId(date));
    await db.weights.put({
      id: weightId(date),
      date,
      kg,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    });
  });
}

export function deleteWeight(date: DateKey) {
  return db.weights.update(weightId(date), { deletedAt: nowIso() });
}

/** Saves the step count for a day (replacing that day's entry). Moving an entry to another date removes the old one. */
export async function saveSteps(date: DateKey, steps: number, previousDate?: DateKey): Promise<void> {
  const now = nowIso();
  await db.transaction('rw', db.steps, async () => {
    if (previousDate && previousDate !== date) await db.steps.update(stepsId(previousDate), { deletedAt: now });
    const old = await db.steps.get(stepsId(date));
    await db.steps.put({
      id: stepsId(date),
      date,
      steps,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    });
  });
}

export function deleteSteps(date: DateKey) {
  return db.steps.update(stepsId(date), { deletedAt: nowIso() });
}
