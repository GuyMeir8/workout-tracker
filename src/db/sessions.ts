import { db } from './db';
import { nowIso } from '../domain/ids';
import { createSession } from '../domain/session';
import { applyTargets } from '../domain/review';
import { todayKey } from '../domain/dates';
import type { ID, Session } from '../domain/types';

/**
 * Applies a change to a stored session and saves it straight away.
 * Every tap during a workout goes through here, which is what makes
 * autosave work: there is no separate "save" step.
 */
export async function updateSession(id: ID, change: (s: Session) => Session): Promise<void> {
  await db.transaction('rw', db.sessions, async () => {
    const current = await db.sessions.get(id);
    if (!current) return;
    await db.sessions.put({ ...change(current), updatedAt: nowIso() });
  });
}

/** Creates a session from a workout and returns its id. */
export async function startSession(templateId: ID): Promise<ID> {
  return db.transaction('rw', db.sessions, db.templates, db.exercises, async () => {
    const template = await db.templates.get(templateId);
    if (!template) throw new Error('Workout not found');
    const exercises = await db.exercises.toArray();
    const session = createSession({
      template,
      exerciseById: new Map(exercises.map((e) => [e.id, e])),
      date: todayKey(),
    });
    await db.sessions.add(session);
    return session.id;
  });
}

/** Soft-deletes a session (kept as a tombstone so deletions can sync later). */
export async function discardSession(id: ID): Promise<void> {
  await updateSession(id, (s) => ({ ...s, deletedAt: nowIso() }));
  // A run logged inside the workout goes with it.
  const run = await db.activities.get(sessionRunId(id));
  if (run && !run.deletedAt) await db.activities.update(run.id, { deletedAt: nowIso(), updatedAt: nowIso() });
}

/** Id of a run logged inside a workout, from before running was removed. */
const sessionRunId = (sessionId: ID) => `run-${sessionId}`;

/**
 * Saves the end-of-workout review: writes the chosen next targets into the
 * workout plan and marks the session as reviewed, in one step.
 * Pass an empty map to keep all targets as they are.
 */
export async function saveReview(
  sessionId: ID,
  targets: ReadonlyMap<ID, readonly number[]>,
  negatives?: ReadonlyMap<ID, readonly number[]>,
): Promise<void> {
  await db.transaction('rw', db.sessions, db.templates, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) return;
    if (targets.size > 0) {
      const template = await db.templates.get(session.templateId);
      if (template) await db.templates.put(applyTargets(template, targets, negatives));
    }
    await db.sessions.put({ ...session, reviewedAt: nowIso() });
  });
}
