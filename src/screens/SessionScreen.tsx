import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { discardSession, updateSession } from '../db/sessions';
import {
  addExercise,
  addSet,
  clearSet,
  defaultTargetFor,
  finishSession,
  isSetLogged,
  defaultNegativesFor,
  lastResultFor,
  loggedSetCount,
  logSet,
  removeExercise,
  removeSet,
  setExerciseNotes,
  swapExercise,
  targetForSet,
  toggleWarmup,
  type SetValues,
} from '../domain/session';
import type { Exercise, Session } from '../domain/types';
import { ExerciseCard, type Draft } from '../components/ExerciseCard';
import { ExercisePicker } from '../components/ExercisePicker';
import { HoldTimer } from '../components/HoldTimer';
import { NotesField } from '../components/NotesField';
import { RestTimerBar } from '../components/RestTimerBar';
import { loadRest, saveRest } from '../lib/restTimerStore';
import { NegativesGuide } from '../components/NegativesGuide';
import { NegTargetEditor } from '../components/NegTargetEditor';
import { negativesOf, negTargetForSet } from '../domain/negatives';
import { inSuperset, nextInSuperset, supersetRestOf } from '../domain/superset';
import { Sheet } from '../components/Sheet';
import { BackIcon, CheckIcon, ChevronIcon, MoreIcon } from '../components/icons';
import { formatClock, useNow } from '../hooks/useNow';
import { useWakeLock } from '../hooks/useWakeLock';
import { tap, unlockAudio } from '../lib/feedback';
import { setSessionNegTarget, setSessionTarget } from '../domain/editing';
import { TargetEditor } from '../components/TargetEditor';
import { useGoBack } from '../components/ui';

type SheetState =
  | { kind: 'menu'; exId: string }
  | { kind: 'swap'; exId: string }
  | { kind: 'target'; exId: string }
  | { kind: 'add' }
  | { kind: 'timer'; exId: string; setId: string }
  | { kind: 'guide'; exId: string; setId: string }
  | { kind: 'session' }
  | { kind: 'finishEmpty' }
  | null;

export function SessionScreen() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const goBack = useGoBack('/');
  const [targetDraft, setTargetDraft] = useState<number[] | null>(null);
  const [negDraft, setNegDraft] = useState<number[] | null>(null);

  const data = useLiveQuery(async () => {
    const [session, exercises, templates, sessions, settings] = await Promise.all([
      db.sessions.get(id),
      db.exercises.toArray(),
      db.templates.toArray(),
      db.sessions.toArray(),
      db.settings.get('settings'),
    ]);
    return { session, exercises, templates, sessions, settings };
  }, [id]);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [sheet, setSheet] = useState<SheetState>(null);
  // A rest saved before a refresh.
  const [rest, setRest] = useState<{ endsAt: number; total: number; next?: string } | null>(() => {
    const saved = loadRest(id);
    return saved ? { endsAt: saved.endsAt, total: saved.total, next: saved.next } : null;
  });
  const [warmupOpen, setWarmupOpen] = useState<boolean | null>(null);
  const now = useNow(1000);

  const session = data?.session;
  const active = !!session && !session.deletedAt;
  useWakeLock(active && session.status === 'in_progress');

  const exerciseById = useMemo(
    () => new Map<string, Exercise>((data?.exercises ?? []).map((e) => [e.id, e])),
    [data?.exercises],
  );

  const change = useCallback((fn: (s: Session) => Session) => updateSession(id, fn), [id]);
  const closeSheet = useCallback(() => setSheet(null), []);
  const dismissRest = useCallback(() => setRest(null), []);

  // Keep the running rest in storage so it survives a refresh.
  useEffect(() => {
    saveRest(rest ? { sessionId: id, ...rest } : null);
  }, [rest, id]);

  if (data === undefined) return null;
  if (!session || session.deletedAt) {
    return (
      <div className="p-6">
        <p className="text-muted">This workout no longer exists.</p>
        <button type="button" onClick={() => navigate('/')} className="mt-4 h-12 font-medium text-accent">
          Back to Today
        </button>
      </div>
    );
  }

  const template = data.templates.find((t) => t.id === session.templateId);
  const warmup = template?.warmup ?? [];
  const warmupDoneCount = warmup.filter((w) => session.warmupDone.includes(w.id)).length;
  const warmupComplete = warmup.length > 0 && warmupDoneCount === warmup.length;
  const showWarmup = warmupOpen ?? !warmupComplete;
  const restSec = data.settings?.restTimerSec ?? 120;
  const autoRest = data.settings?.restTimerAuto ?? true;
  const elapsed = (now - Date.parse(session.startedAt)) / 1000;

  const log = (exId: string, setId: string, values: SetValues) => {
    unlockAudio();
    const before = session.exercises.find((e) => e.id === exId)?.sets.find((s) => s.id === setId);
    void change((s) => logSet(s, exId, setId, values));
    // Newly logged (not an edit): haptic + rest timer.
    if (before && !isSetLogged(before)) {
      tap();
      // Superset: a short rest, then the next exercise of the superset; the full rest comes after the last one.
      const next = nextInSuperset(session, exId);
      const nextName = next ? exerciseById.get(next.exerciseId)?.name : undefined;
      const sec = next ? supersetRestOf(data.settings) : restSec;
      if (autoRest && sec > 0) setRest({ endsAt: Date.now() + sec * 1000, total: sec, next: nextName });
      else if (next) setRest(null);
    }
  };

  const finish = async () => {
    if (loggedSetCount(session) === 0) return setSheet({ kind: 'finishEmpty' });
    if (session.status !== 'completed') await change((s) => finishSession(s));
    // The review suggests next targets; once saved, Done just goes home.
    if (session.reviewedAt) goBack();
    else navigate(`/session/${session.id}/review`, { replace: true });
  };

  const discard = async () => {
    await discardSession(session.id);
    navigate('/', { replace: true });
  };

  const menuItem = sheet && 'exId' in sheet ? session.exercises.find((e) => e.id === sheet.exId) : undefined;
  const menuExercise = menuItem ? exerciseById.get(menuItem.exerciseId) : undefined;
  const timerSet =
    sheet?.kind === 'timer' || sheet?.kind === 'guide' ? (menuItem?.sets.findIndex((s) => s.id === sheet.setId) ?? -1) : -1;
  const menuNeg = negativesOf(menuExercise) && menuItem?.negatives ? menuItem.negatives : null;
  const supersetCount = (i: number) => {
    // Position within a run of exercises linked as a superset, e.g. "1 of 2".
    let start = i;
    while (start > 0 && session.exercises[start].supersetWithPrev) start--;
    let end = i;
    while (session.exercises[end + 1]?.supersetWithPrev) end++;
    return `Superset · ${i - start + 1} of ${end - start + 1}`;
  };

  return (
    <div className="pb-32">
      {/* Header */}
      <header
        className="sticky top-0 z-10 -mx-5 flex items-center gap-2 border-b border-line bg-bg/90 px-2 pb-2 backdrop-blur-md"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}
      >
        <button
          type="button"
          aria-label="Back"
          onClick={goBack}
          className="grid h-11 w-11 place-items-center rounded-xl text-muted active:bg-surface"
        >
          <BackIcon />
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">
            {template ? `Workout ${template.code} · ${template.name}` : 'Workout'}
          </div>
          <div className="text-xs text-muted tabular-nums">
            {session.status === 'completed' ? 'Finished' : formatClock(elapsed)} · {loggedSetCount(session)} sets
          </div>
        </div>
        <button
          type="button"
          aria-label="Workout options"
          onClick={() => setSheet({ kind: 'session' })}
          className="grid h-11 w-11 place-items-center rounded-xl text-muted active:bg-surface"
        >
          <MoreIcon />
        </button>
      </header>

      <div className="animate-rise-in mt-4 space-y-3">
        {/* Warm-up */}
        {warmup.length > 0 && (
          <section className="rounded-3xl bg-surface">
            <button
              type="button"
              onClick={() => setWarmupOpen(!showWarmup)}
              aria-expanded={showWarmup}
              className="flex h-14 w-full items-center gap-2 px-4 text-left"
            >
              <span className="flex-1 font-semibold">Warm-up</span>
              <span className={`text-sm tabular-nums ${warmupComplete ? 'text-accent' : 'text-muted'}`}>
                {warmupDoneCount}/{warmup.length}
              </span>
              <ChevronIcon
                width={20}
                height={20}
                className={`text-muted transition-transform ${showWarmup ? 'rotate-180' : ''}`}
              />
            </button>
            {showWarmup && (
              <ul className="px-2 pb-2">
                {warmup.map((w) => {
                  const done = session.warmupDone.includes(w.id);
                  return (
                    <li key={w.id}>
                      <button
                        type="button"
                        aria-pressed={done}
                        onClick={() => {
                          unlockAudio();
                          void change((s) => toggleWarmup(s, w.id));
                        }}
                        className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left active:bg-surface-2"
                      >
                        <span
                          className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg border transition-colors ${
                            done ? 'border-accent bg-accent text-accent-fg' : 'border-edge'
                          }`}
                        >
                          {done && <CheckIcon width={16} height={16} />}
                        </span>
                        <span className={`flex-1 ${done ? 'text-muted line-through' : ''}`}>{w.label}</span>
                        {w.detail && <span className="text-sm text-muted">{w.detail}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* Exercises */}
        {session.exercises.map((item, i) => {
          const exercise = exerciseById.get(item.exerciseId);
          if (!exercise) return null;
          return (
            <ExerciseCard
              key={item.id}
              item={item}
              exercise={exercise}
              badge={inSuperset(session, item.id) ? supersetCount(i) : undefined}
              onGuide={(setId) => {
                unlockAudio();
                setRest(null);
                setSheet({ kind: 'guide', exId: item.id, setId });
              }}
              last={lastResultFor(item.exerciseId, data.sessions, session.id)}
              drafts={drafts}
              onDraft={(setId, d) => setDrafts((prev) => ({ ...prev, [setId]: d }))}
              onLog={(setId, v) => log(item.id, setId, v)}
              onClear={(setId) => void change((s) => clearSet(s, item.id, setId))}
              onTimer={(setId) => {
                unlockAudio();
                setRest(null);
                setSheet({ kind: 'timer', exId: item.id, setId });
              }}
              onAddSet={() => void change((s) => addSet(s, item.id))}
              onRemoveSet={(setId) => void change((s) => removeSet(s, item.id, setId))}
              onMenu={() => setSheet({ kind: 'menu', exId: item.id })}
            />
          );
        })}

        <button
          type="button"
          onClick={() => setSheet({ kind: 'add' })}
          className="h-14 w-full rounded-3xl border border-dashed border-edge font-medium text-muted active:bg-surface"
        >
          + Add exercise
        </button>

        {/* Session notes and RPE */}
        <section className="rounded-3xl bg-surface p-4">
          <h3 className="mb-3 font-semibold">How did it feel?</h3>
          <div className="mb-1 flex items-baseline justify-between text-sm">
            <span className="text-muted">Effort (RPE)</span>
            <span className="text-muted">optional</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
              const on = session.rpe === n;
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => void change((s) => ({ ...s, rpe: s.rpe === n ? null : n }))}
                  className={`h-11 rounded-lg text-sm font-semibold tabular-nums transition-colors ${
                    on ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted active:bg-line'
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
          <div className="mt-4">
            <NotesField
              label="Workout notes"
              placeholder="Notes (optional)"
              value={session.notes ?? ''}
              onSave={(notes) => void change((s) => ({ ...s, notes }))}
            />
          </div>
        </section>

        <button
          type="button"
          onClick={finish}
          className="h-14 w-full rounded-2xl bg-accent text-base font-semibold text-accent-fg active:opacity-90"
        >
          {session.status === 'completed' ? 'Done' : 'Finish workout'}
        </button>
      </div>

      {rest && (
        <RestTimerBar
          endsAt={rest.endsAt}
          totalSec={rest.total}
          onAdjust={(d) =>
            setRest((r) => (r ? { ...r, endsAt: Math.max(Date.now(), r.endsAt + d * 1000), total: Math.max(15, r.total + d) } : r))
          }
          onDismiss={dismissRest}
          next={rest.next}
          keepPopOut
        />
      )}

      {/* Exercise options */}
      <Sheet open={sheet?.kind === 'menu' && !!menuExercise} title={menuExercise?.name ?? ''} onClose={closeSheet}>
        {menuItem && (
          <div className="space-y-2">
            <NotesField
              label="Exercise notes"
              placeholder="Notes for this exercise"
              value={menuItem.notes ?? ''}
              onSave={(notes) => void change((s) => setExerciseNotes(s, menuItem.id, notes))}
            />
            <button
              type="button"
              onClick={() => {
                setTargetDraft([...menuItem.target]);
                setNegDraft(menuItem.negatives ? [...menuItem.negatives] : null);
                setSheet({ kind: 'target', exId: menuItem.id });
              }}
              className="h-14 w-full rounded-2xl bg-surface-2 px-4 text-left font-medium active:bg-line"
            >
              Change today's target
            </button>
            <button
              type="button"
              onClick={() => setSheet({ kind: 'swap', exId: menuItem.id })}
              className="h-14 w-full rounded-2xl bg-surface-2 px-4 text-left font-medium active:bg-line"
            >
              Swap for another exercise
            </button>
            <button
              type="button"
              onClick={() => {
                void change((s) => removeExercise(s, menuItem.id));
                closeSheet();
              }}
              className="h-14 w-full rounded-2xl bg-surface-2 px-4 text-left font-medium text-red-400 active:bg-line"
            >
              Remove from this workout
            </button>
            <p className="pt-1 text-xs text-muted">Swapping or removing only affects today. Your workout plan stays the same.</p>
          </div>
        )}
      </Sheet>

      {/* Swap / add exercise */}
      <Sheet
        open={sheet?.kind === 'swap' || sheet?.kind === 'add'}
        title={sheet?.kind === 'swap' ? `Swap ${menuExercise?.name ?? ''} for…` : 'Add an exercise for today'}
        onClose={closeSheet}
      >
        <ExercisePicker
          exercises={data.exercises}
          exclude={new Set(session.exercises.map((e) => e.exerciseId))}
          onPick={(ex) => {
            const target = defaultTargetFor(ex, data.templates);
            const negatives = defaultNegativesFor(ex, data.templates);
            if (sheet?.kind === 'swap') void change((s) => swapExercise(s, sheet.exId, ex, target, negatives));
            else void change((s) => addExercise(s, ex, target, negatives));
            closeSheet();
          }}
        />
      </Sheet>

      {/* Today's target */}
      <Sheet
        open={sheet?.kind === 'target' && !!menuExercise && !!targetDraft}
        title={menuExercise ? `${menuExercise.name}: today's target${menuExercise.unilateral ? ' (per side)' : ''}` : ''}
        onClose={closeSheet}
      >
        {sheet?.kind === 'target' && menuItem && menuExercise && targetDraft && (
          <>
            {menuNeg && negDraft ? (
              <NegTargetEditor
                label="Today's target"
                target={targetDraft}
                negatives={negDraft}
                max={negativesOf(menuExercise)!.max}
                onChange={(t, n) => {
                  setTargetDraft(t);
                  setNegDraft(n);
                }}
              />
            ) : (
              <TargetEditor
                label="Today's target"
                value={targetDraft}
                step={menuExercise.kind === 'hold' ? 5 : 1}
                unit={menuExercise.kind === 'hold' ? 's' : undefined}
                onChange={setTargetDraft}
              />
            )}
            <p className="mt-3 text-xs text-muted">
              Applies to this workout. At the end, the review suggests next time's target from it.
            </p>
            <button
              type="button"
              onClick={() => {
                void change((s) =>
                  menuNeg && negDraft
                    ? setSessionNegTarget(s, menuItem.id, targetDraft, negDraft)
                    : setSessionTarget(s, menuItem.id, targetDraft),
                );
                closeSheet();
              }}
              className="mt-4 h-12 w-full rounded-xl bg-accent font-semibold text-accent-fg"
            >
              Save
            </button>
          </>
        )}
      </Sheet>

      {/* Hold timer */}
      <Sheet
        open={sheet?.kind === 'timer' && !!menuExercise && timerSet >= 0}
        title={menuExercise ? `${menuExercise.name} · set ${timerSet + 1}` : ''}
        onClose={closeSheet}
      >
        {sheet?.kind === 'timer' && menuItem && menuExercise && (
          <HoldTimer
            target={targetForSet(menuItem.target, timerSet)}
            unilateral={menuExercise.unilateral}
            onCancel={closeSheet}
            onDone={(values) => {
              log(menuItem.id, sheet.setId, values);
              closeSheet();
            }}
          />
        )}
      </Sheet>

      {/* Guided set with negatives (superset training) */}
      <Sheet
        open={sheet?.kind === 'guide' && !!menuExercise && timerSet >= 0}
        title={menuExercise ? `${menuExercise.name} · set ${timerSet + 1}` : ''}
        onClose={closeSheet}
      >
        {sheet?.kind === 'guide' && menuItem && menuExercise && negativesOf(menuExercise) && timerSet >= 0 && (
          <NegativesGuide
            key={sheet.setId}
            exerciseName={menuExercise.name}
            reps={targetForSet(menuItem.target, timerSet)}
            negatives={negTargetForSet(menuItem.negatives, timerSet)}
            config={negativesOf(menuExercise)!}
            onCancel={closeSheet}
            onDone={(values) => {
              log(menuItem.id, sheet.setId, values);
              closeSheet();
            }}
          />
        )}
      </Sheet>

      {/* Workout options */}
      <Sheet open={sheet?.kind === 'session'} title="Workout options" onClose={closeSheet}>
        <button
          type="button"
          onClick={discard}
          className="h-14 w-full rounded-2xl bg-surface-2 px-4 text-left font-medium text-red-400 active:bg-line"
        >
          Discard this workout
        </button>
        <p className="mt-2 text-xs text-muted">Deletes everything logged in this session.</p>
      </Sheet>

      {/* Finish with nothing logged */}
      <Sheet open={sheet?.kind === 'finishEmpty'} title="No sets logged" onClose={closeSheet}>
        <p className="mb-4">You haven't logged any sets. Discard this workout?</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={closeSheet} className="h-14 rounded-2xl bg-surface-2 font-medium active:bg-line">
            Keep going
          </button>
          <button type="button" onClick={discard} className="h-14 rounded-2xl bg-red-500/90 font-semibold text-white active:opacity-90">
            Discard
          </button>
        </div>
      </Sheet>
    </div>
  );
}
