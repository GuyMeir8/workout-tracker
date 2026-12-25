import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { format, parseISO } from 'date-fns';
import { db } from '../db/db';
import { todayKey } from '../domain/dates';
import { formatResult } from '../domain/session';
import { activitySummary, activityType } from '../domain/activities';
import { ActivityIcon } from '../components/activityIcons';
import { currentWeight } from '../domain/weight';
import { averageSteps, formatSteps } from '../domain/steps';
import {
  activityCountByDate,
  barUnitFor,
  calendarWeeks,
  countByDate,
  countedSessions,
  exerciseHistory,
  loggedExerciseCounts,
  periodCounts,
  PROGRESS_RANGES,
  progressRangeStart,
  RANGE_NAMES,
  weeksBetween,
  type ProgressRange,
} from '../domain/progress';
import { useProgressRange } from '../hooks/useProgressRange';
import type { Exercise, WorkoutTemplate } from '../domain/types';
import { ExerciseLineChart, PeriodBars, TrainingCalendar } from '../components/charts';
import { CaloriesCard } from '../components/CaloriesCard';
import { LinkRow, PageHeader, SectionTitle, Segmented } from '../components/ui';
import { ChevronIcon } from '../components/icons';

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl bg-surface px-3 py-3">
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}

const unitOf = (e: Exercise) => (e.kind === 'hold' ? 's' : 'reps');

const RANGE_OPTIONS = PROGRESS_RANGES.map((r) => ({ value: r, label: r }));

function RangePicker({ value, onChange }: { value: ProgressRange; onChange: (r: ProgressRange) => void }) {
  return <Segmented value={value} options={RANGE_OPTIONS} onChange={onChange} />;
}

/** The Progress tab: exercises, weight and running links, workouts per period and the calendar. */
export function ProgressScreen() {
  const navigate = useNavigate();
  const [range, setRange] = useProgressRange();
  const today = todayKey();
  const data = useLiveQuery(async () => {
    const [sessions, templates, exercises, activities, weights, steps, settings] = await Promise.all([
      db.sessions.toArray(),
      db.templates.toArray(),
      db.exercises.toArray(),
      db.activities.toArray(),
      db.weights.toArray(),
      db.steps.toArray(),
      db.settings.get('settings'),
    ]);
    return {
      sessions: countedSessions(sessions),
      templates,
      exercises,
      activities: activities.filter((a) => !a.deletedAt),
      weight: currentWeight(weights),
      steps,
      settings,
    };
  });
  if (!data) return null;

  const { templates, exercises, weight } = data;
  const earliest = [data.sessions[0]?.date, ...data.activities.map((a) => a.date)].filter(Boolean).sort()[0] ?? null;
  const from = progressRangeStart(range, today, earliest);
  const inRange = (d: string) => d >= from && d <= today;
  const sessions = data.sessions.filter((s) => inRange(s.date));
  const activities = data.activities.filter((a) => inRange(a.date));

  const templateById = new Map<string, WorkoutTemplate>(templates.map((t) => [t.id, t]));
  const byDate = countByDate(data.sessions);
  const activitiesByDate = activityCountByDate(data.activities);
  const weeks = weeksBetween(from, today);
  // Sessions in the period by kind, most first; kinds you didn't do are left out.
  const kinds = new Map<string, number>();
  for (const a of activities) kinds.set(a.typeId, (kinds.get(a.typeId) ?? 0) + 1);
  const breakdown = [
    ...(sessions.length ? [{ key: 'strength', icon: 'strength', name: 'Resistance training', n: sessions.length }] : []),
    ...[...kinds].map(([id, n]) => {
      const t = activityType(id);
      return { key: id, icon: t.icon, name: t.name, n };
    }),
  ].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const total = sessions.length + activities.length;
  const unit = barUnitFor(from, today);
  const runs = activities.filter((a) => a.typeId === 'run').length;

  const describe = (date: string) => {
    const names = [
      ...data.sessions
        .filter((s) => s.date === date)
        .map((s) => {
          const t = templateById.get(s.templateId);
          return t ? `Workout ${t.code} · ${t.name}` : 'Workout';
        }),
      ...data.activities.filter((a) => a.date === date).map((a) => activitySummary(a).title),
    ];
    return names.length ? names.join(', ') : null;
  };

  const counts = loggedExerciseCounts(sessions);
  const tracked = exercises
    .filter((e) => counts.has(e.id) && !e.deletedAt)
    .map((e) => {
      const pts = exerciseHistory(e.id, e.unilateral, sessions);
      return { e, first: pts[0], last: pts.at(-1)!, n: pts.length };
    })
    .sort((a, b) => (a.last.startedAt < b.last.startedAt ? 1 : a.last.startedAt > b.last.startedAt ? -1 : a.e.name.localeCompare(b.e.name)));

  return (
    <div className="animate-rise-in">
      <h1 className="text-3xl font-semibold tracking-tight">Progress</h1>

      <div className="mt-5">
        <RangePicker value={range} onChange={setRange} />
      </div>

      <div className="mt-3 flex items-center gap-4 rounded-2xl bg-surface px-4 py-3">
        <div className="shrink-0 pr-4 text-center">
          <div className="text-4xl font-semibold tabular-nums">{total}</div>
          <div className="text-xs text-muted">{total === 1 ? 'session' : 'sessions'}</div>
        </div>
        {breakdown.length > 0 ? (
          <ul className="min-w-0 flex-1 space-y-1.5 border-l border-line pl-4">
            {breakdown.map((b) => (
              <li key={b.key} className="flex items-center gap-2 text-sm">
                <ActivityIcon icon={b.icon} size={16} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                <span className="font-semibold tabular-nums">{b.n}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex-1 border-l border-line pl-4 text-sm text-muted">Nothing logged in this period yet.</p>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">
        {range === 'All' ? 'All time' : `The ${RANGE_NAMES[range]}`}: {format(parseISO(from), 'MMM d, yyyy')} – today
      </p>

      <SectionTitle>Exercises</SectionTitle>
      {tracked.length === 0 ? (
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted">
          {data.sessions.length ? 'No workouts in this period.' : 'Finish a workout and your progress shows up here.'}
        </p>
      ) : (
        <>
          <ul className="space-y-2">
            {tracked.map(({ e, first, last, n }) => {
              const diff = last.total - first.total;
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/progress/${e.id}`)}
                    className="flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-left active:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{e.name}</span>
                      <span className="block text-sm text-muted">
                        Last: {formatResult(last.sets, e.unilateral)}
                        {e.unilateral ? ' (L/R)' : ''} · {n} workout{n === 1 ? '' : 's'}
                      </span>
                    </span>
                    {n > 1 && (
                      <span className={`shrink-0 text-sm font-medium tabular-nums ${diff > 0 ? 'text-accent' : 'text-muted'}`}>
                        {diff > 0 ? '+' : ''}
                        {diff} {unitOf(e)}
                      </span>
                    )}
                    <ChevronIcon width={18} height={18} className="shrink-0 -rotate-90 text-muted" />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-muted">The number on the right: change in total over this period.</p>
        </>
      )}

      <SectionTitle>Body weight</SectionTitle>
      <LinkRow onClick={() => navigate('/weight')} detail={weight !== null ? `${weight} kg` : 'Not logged yet'}>
        <span className="block font-medium">Weight chart</span>
        <span className="block text-xs text-muted">Average of your last 3 entries</span>
      </LinkRow>

      <SectionTitle>Steps</SectionTitle>
      {(() => {
        const avg = averageSteps(data.steps, from, today);
        return (
          <LinkRow onClick={() => navigate('/steps')} detail={avg !== null ? `${formatSteps(avg)} a day` : 'Not logged'}>
            <span className="block font-medium">Steps chart</span>
            <span className="block text-xs text-muted">Average per logged day in this period</span>
          </LinkRow>
        );
      })()}

      <SectionTitle>Running</SectionTitle>
      <LinkRow
        onClick={() => navigate('/progress/running')}
        detail={runs ? `${runs} run${runs === 1 ? '' : 's'}` : 'No runs'}
      >
        <span className="block font-medium">Running progress</span>
        <span className="block text-xs text-muted">Times for 5 km, 10 km… and your longest run</span>
      </LinkRow>

      <SectionTitle>Calories burned</SectionTitle>
      <CaloriesCard
        settings={data.settings}
        weight={weight}
        sessions={data.sessions}
        activities={data.activities}
        steps={data.steps}
        exercises={exercises}
        templates={templates}
        from={from}
        today={today}
      />

      {/* Short periods have no bar chart: the calendar already shows single days. */}
      {unit !== 'day' && (
        <>
          <SectionTitle>{`${data.activities.length ? 'Training' : 'Workouts'} per ${unit}`}</SectionTitle>
          <div className="rounded-2xl bg-surface p-4">
            <PeriodBars key={`${range}-${unit}`} bars={periodCounts(byDate, activitiesByDate, from, today, unit)} unit={unit} />
          </div>
        </>
      )}

      <SectionTitle>Calendar</SectionTitle>
      <div className="rounded-2xl bg-surface p-4">
        <TrainingCalendar weeks={calendarWeeks(byDate, today, Math.max(5, weeks), activitiesByDate)} today={today} describe={describe} />
      </div>
    </div>
  );
}

/** One exercise over time: total per workout against the target, and every result. */
export function ExerciseProgressScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<number | null>(null);
  const [range, setRangeRaw] = useProgressRange();
  const setRange = (r: ProgressRange) => {
    setSelected(null);
    setRangeRaw(r);
  };
  const data = useLiveQuery(async () => {
    const [exercise, sessions] = await Promise.all([db.exercises.get(id ?? ''), db.sessions.toArray()]);
    return { exercise, sessions };
  }, [id]);
  if (!data) return null;
  if (!data.exercise) return <Navigate to="/progress" replace />;

  const e = data.exercise;
  const all = exerciseHistory(e.id, e.unilateral, data.sessions);
  const today = todayKey();
  const from = progressRangeStart(range, today, all[0]?.date ?? null);
  const pts = all.filter((x) => x.date >= from);
  const unit = unitOf(e);
  const sel = selected !== null && selected < pts.length ? selected : pts.length - 1;
  const p = pts[sel];
  const bestEver = pts.length ? Math.max(...pts.map((x) => x.best)) : 0;

  return (
    <div className="pb-12">
      <PageHeader title={e.name} fallback="/progress" />

      <div className="mt-5">
        <RangePicker value={range} onChange={setRange} />
      </div>

      {pts.length === 0 ? (
        <p className="mt-6 text-muted">{all.length ? `No results in the ${RANGE_NAMES[range]}.` : 'No results yet for this exercise.'}</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Stat label={`First total`} value={pts[0].total} />
            <Stat label={`Last total`} value={pts.at(-1)!.total} />
            <Stat label={`Best set${e.unilateral ? ' / side' : ''}`} value={bestEver} />
          </div>

          <SectionTitle>Total {unit} per workout</SectionTitle>
          <div className="rounded-2xl bg-surface p-4">
            <ExerciseLineChart
              points={pts.map((x) => ({ date: x.date, value: x.total, target: x.targetTotal }))}
              unit={unit}
              selected={sel}
              onSelect={setSelected}
            />
            <p className="mt-2 min-h-10 text-sm text-muted">
              {format(parseISO(p.date), 'EEE, MMM d')}: <span className="font-medium text-fg">{p.total} {unit}</span>{' '}
              (target {p.targetTotal})
              <br />
              Sets: {formatResult(p.sets, e.unilateral)} · Target: {p.target.join(' · ')}
            </p>
            {e.unilateral && <p className="mt-1 text-xs text-muted">Per-side exercises count the weaker side.</p>}
          </div>

          <SectionTitle>Every workout</SectionTitle>
          <ul className="space-y-2">
            {[...pts].reverse().map((x) => (
              <li key={x.sessionId}>
                <button
                  type="button"
                  onClick={() => navigate(`/session/${x.sessionId}`)}
                  className="flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-left active:bg-surface-2"
                >
                  <span className="w-20 shrink-0 text-sm text-muted">{format(parseISO(x.date), 'MMM d')}</span>
                  <span className="min-w-0 flex-1 truncate tabular-nums">{formatResult(x.sets, e.unilateral)}</span>
                  <span className="shrink-0 text-sm text-muted tabular-nums">
                    {x.total} {unit}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
