import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import { db } from '../db/db';
import { updateSettings, useSettings } from '../hooks/useAppData';
import { WEEKDAY_SHORT } from '../domain/dates';
import type { Theme, Weekday } from '../domain/types';
import { MinusIcon, PlusIcon } from '../components/icons';
import { AboutYouCard } from '../components/AboutYouCard';
import { SyncCard } from '../components/SyncCard';
import { BackupCard } from '../components/BackupCard';
import { ExportCard } from '../components/ExportCard';
import { TimerAlertsRow } from '../components/TimerAlertsRow';
import { LinkRow, MoveButtons, SwitchRow } from '../components/ui';
import { supersetRestOf } from '../domain/superset';
import { createTemplate } from '../db/edit';
import { cleanRotation, moveItem } from '../domain/editing';
import { useNavigate } from 'react-router';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-xs font-semibold tracking-widest text-muted uppercase">{title}</h2>
      {children}
    </section>
  );
}

export function SettingsScreen() {
  const settings = useSettings();
  const navigate = useNavigate();
  const templates = useLiveQuery(() => db.templates.toArray());
  const exerciseCount = useLiveQuery(() => db.exercises.filter((e) => !e.archived && !e.deletedAt).count());
  if (!settings) return null;

  const toggleDay = (d: Weekday) => {
    const days = settings.trainingDays.includes(d)
      ? settings.trainingDays.filter((x) => x !== d)
      : [...settings.trainingDays, d].sort((a, b) => a - b);
    updateSettings({ trainingDays: days });
  };

  const setRest = (sec: number) => updateSettings({ restTimerSec: Math.min(600, Math.max(15, sec)) });
  const supersetRest = supersetRestOf(settings);
  const setSupersetRest = (sec: number) => updateSettings({ supersetRestSec: Math.min(300, Math.max(0, sec)) });
  const active = (templates ?? []).filter((t) => !t.deletedAt);
  const rotation = cleanRotation(settings.rotation, active);
  const byId = new Map(active.map((t) => [t.id, t]));
  const inRotation = rotation.map((id) => byId.get(id)!);
  const others = active.filter((t) => !rotation.includes(t.id));

  return (
    <div className="animate-rise-in">
      <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>

      <Section title="Backup & sync">
        <SyncCard />
      </Section>

      <Section title="About you">
        <AboutYouCard settings={settings} />
      </Section>

      <Section title="Appearance">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1">
          {(['dark', 'light'] as Theme[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => updateSettings({ theme: t })}
              className={`h-12 rounded-xl text-sm font-medium capitalize transition-colors ${
                settings.theme === t ? 'bg-surface-2 text-fg' : 'text-muted'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Training days">
        <div className="grid grid-cols-7 gap-1.5">
          {WEEKDAY_SHORT.map((label, i) => {
            const on = settings.trainingDays.includes(i as Weekday);
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => toggleDay(i as Weekday)}
                className={`h-12 rounded-xl text-xs font-semibold transition-colors ${
                  on ? 'bg-accent text-accent-fg' : 'bg-surface text-muted'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted">Other days show as rest days. You can still train on them.</p>
      </Section>

      <Section title="Rest timer">
        <div className="flex items-center justify-between rounded-2xl bg-surface p-2">
          <button
            type="button"
            aria-label="Shorter"
            onClick={() => setRest(settings.restTimerSec - 15)}
            className="grid h-12 w-12 place-items-center rounded-xl bg-surface-2 active:bg-line"
          >
            <MinusIcon />
          </button>
          <span className="text-lg font-semibold tabular-nums">{settings.restTimerSec} s</span>
          <button
            type="button"
            aria-label="Longer"
            onClick={() => setRest(settings.restTimerSec + 15)}
            className="grid h-12 w-12 place-items-center rounded-xl bg-surface-2 active:bg-line"
          >
            <PlusIcon />
          </button>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.restTimerAuto ?? true}
          onClick={() => updateSettings({ restTimerAuto: !(settings.restTimerAuto ?? true) })}
          className="mt-2 flex h-14 w-full items-center justify-between rounded-2xl bg-surface px-4 text-left"
        >
          <span>Start automatically after each set</span>
          <span
            className={`relative h-7 w-12 rounded-full transition-colors ${
              (settings.restTimerAuto ?? true) ? 'bg-accent' : 'bg-line'
            }`}
          >
            <span
              className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white transition-transform ${
                (settings.restTimerAuto ?? true) ? 'translate-x-5' : ''
              }`}
            />
          </span>
        </button>
        <TimerAlertsRow />
      </Section>

      <Section title="Workouts">
        <ul className="space-y-2">
          {inRotation.map((t, i) => (
            <li key={t.id} className="flex items-center gap-1 rounded-2xl bg-surface pr-1">
              <button
                type="button"
                onClick={() => navigate(`/workouts/${t.id}`)}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-2 text-left active:bg-surface-2"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft font-semibold text-accent">{t.code}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.name}</span>
                  <span className="block text-xs text-muted">{t.exercises.length} exercises</span>
                </span>
              </button>
              <MoveButtons
                label={t.name}
                onUp={i > 0 ? () => updateSettings({ rotation: moveItem(rotation, i, i - 1) }) : undefined}
                onDown={i < inRotation.length - 1 ? () => updateSettings({ rotation: moveItem(rotation, i, i + 1) }) : undefined}
              />
            </li>
          ))}
          {others.map((t) => (
            <li key={t.id}>
              <LinkRow onClick={() => navigate(`/workouts/${t.id}`)} detail="Not in rotation">
                <span className="font-medium">{t.code} · {t.name}</span>
              </LinkRow>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={async () => navigate(`/workouts/${await createTemplate()}`)}
          className="mt-2 h-12 w-full rounded-2xl border border-dashed border-edge font-medium text-muted active:bg-surface"
        >
          + New workout
        </button>
        <p className="mt-2 text-xs text-muted">
          Rotation: {inRotation.map((t) => t.code).join(' → ') || 'empty'}. The arrows change the order.
        </p>
      </Section>

      <Section title="Superset training">
        <SwitchRow
          label="Superset training"
          hint="Run first, supersets and negatives with a guided countdown"
          checked={!!settings.supersetTraining}
          onChange={(supersetTraining) => updateSettings({ supersetTraining })}
        />
        {settings.supersetTraining && (
          <>
            <div className="mt-2 flex items-center justify-between rounded-2xl bg-surface p-2 pl-4">
              <span>
                <span className="block">Rest inside a superset</span>
                <span className="block text-xs text-muted">Between its exercises; the full rest comes after the last</span>
              </span>
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Shorter superset rest"
                  onClick={() => setSupersetRest(supersetRest - 5)}
                  className="grid h-11 w-11 place-items-center rounded-xl bg-surface-2 active:bg-line"
                >
                  <MinusIcon width={18} height={18} />
                </button>
                <span className="w-12 text-center font-semibold tabular-nums">{supersetRest} s</span>
                <button
                  type="button"
                  aria-label="Longer superset rest"
                  onClick={() => setSupersetRest(supersetRest + 5)}
                  className="grid h-11 w-11 place-items-center rounded-xl bg-surface-2 active:bg-line"
                >
                  <PlusIcon width={18} height={18} />
                </button>
              </span>
            </div>
            <p className="mt-2 text-xs text-muted">
              Set these up when you edit a workout (start with a run, superset with the exercise above) and in the
              exercise library (negatives).
            </p>
          </>
        )}
      </Section>

      <Section title="Today screen">
        <LinkRow onClick={() => navigate('/today-cards')}>
          <span className="font-medium">Today cards</span>
        </LinkRow>
      </Section>

      <Section title="Exercises">
        <LinkRow onClick={() => navigate('/exercises')} detail={exerciseCount}>
          <span className="font-medium">Exercise library</span>
        </LinkRow>
      </Section>

      <Section title="Backup file">
        <BackupCard />
      </Section>

      <Section title="Spreadsheet export">
        <ExportCard />
      </Section>

      {import.meta.env.VITE_BUILD_TIME && (
        <p className="mt-6 text-center text-xs text-muted">
          Version{' '}
          {new Date(import.meta.env.VITE_BUILD_TIME).toLocaleString(undefined, {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </p>
      )}
    </div>
  );
}
