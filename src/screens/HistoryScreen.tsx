import { useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { format, isSameMonth, parseISO } from 'date-fns';
import { db } from '../db/db';
import { loadActivities } from '../db/log';
import { loggedSetCount } from '../domain/session';
import { sessionCountsAsDone } from '../domain/rotation';
import { activitySummary } from '../domain/activities';
import type { Activity, Session, WorkoutTemplate } from '../domain/types';
import { ChevronIcon } from '../components/icons';

function minutes(s: Session): number | null {
  if (!s.finishedAt) return null;
  return Math.max(1, Math.round((Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60000));
}

/** Past workouts, newest first, grouped by month. Tap one to see or edit it. */
export function HistoryScreen() {
  const navigate = useNavigate();
  const data = useLiveQuery(async () => {
    const [sessions, templates, activities] = await Promise.all([
      db.sessions.toArray(),
      db.templates.toArray(),
      loadActivities(),
    ]);
    return {
      activities,
      sessions: sessions
        .filter((s) => !s.deletedAt && (s.status === 'in_progress' || sessionCountsAsDone(s)))
        .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)),
      templateById: new Map<string, WorkoutTemplate>(templates.map((t) => [t.id, t])),
    };
  });
  if (!data) return null;

  const { sessions, templateById, activities } = data;
  type Item = { kind: 'session'; s: Session; key: string } | { kind: 'activity'; a: Activity; key: string };
  // Newest first: by date, then by time of day (activities by when they were logged).
  const items: Item[] = [
    ...sessions.map((s) => ({ kind: 'session' as const, s, key: s.date + s.startedAt })),
    ...activities.map((a) => ({ kind: 'activity' as const, a, key: a.date + a.createdAt })),
  ].sort((x, y) => (x.key < y.key ? 1 : -1));
  const groups: { month: string; items: Item[] }[] = [];
  for (const it of items) {
    const month = format(parseISO(it.kind === 'session' ? it.s.date : it.a.date), 'MMMM yyyy');
    if (groups.at(-1)?.month !== month) groups.push({ month, items: [] });
    groups.at(-1)!.items.push(it);
  }
  const thisMonth = sessions.filter((s) => isSameMonth(parseISO(s.date), new Date())).length;
  const thisMonthActivities = activities.filter((a) => isSameMonth(parseISO(a.date), new Date())).length;

  return (
    <div className="animate-rise-in">
      <h1 className="text-3xl font-semibold tracking-tight">History</h1>
      {items.length === 0 ? (
        <p className="mt-6 text-muted">No workouts yet. Finished workouts and activities show up here.</p>
      ) : (
        <p className="mt-1 text-muted">
          This month: {thisMonth} workout{thisMonth === 1 ? '' : 's'}
          {thisMonthActivities > 0 && ` · ${thisMonthActivities} activit${thisMonthActivities === 1 ? 'y' : 'ies'}`}
        </p>
      )}

      {groups.map((g) => (
        <section key={g.month} className="mt-8">
          <h2 className="mb-3 text-xs font-semibold tracking-widest text-muted uppercase">{g.month}</h2>
          <ul className="space-y-2">
            {g.items.map((it) => {
              if (it.kind === 'activity') {
                const a = it.a;
                const sum = activitySummary(a);
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/activity/${a.id}`)}
                      className="flex w-full items-center gap-4 rounded-2xl bg-surface px-4 py-3 text-left active:bg-surface-2"
                    >
                      <span className="w-10 shrink-0 text-center">
                        <span className="block text-xs text-muted uppercase">{format(parseISO(a.date), 'EEE')}</span>
                        <span className="block text-xl font-semibold tabular-nums">{format(parseISO(a.date), 'd')}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 font-medium">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-activity" />
                          {sum.title}
                        </span>
                        <span className="block truncate text-sm text-muted">{sum.details}</span>
                      </span>
                      <ChevronIcon width={18} height={18} className="shrink-0 -rotate-90 text-muted" />
                    </button>
                  </li>
                );
              }
              const s = it.s;
              const t = templateById.get(s.templateId);
              const mins = minutes(s);
              const details = [
                `${loggedSetCount(s)} set${loggedSetCount(s) === 1 ? '' : 's'}`,
                mins ? `${mins} min` : null,
                s.rpe ? `RPE ${s.rpe}` : null,
              ].filter(Boolean);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/session/${s.id}`)}
                    className="flex w-full items-center gap-4 rounded-2xl bg-surface px-4 py-3 text-left active:bg-surface-2"
                  >
                    <span className="w-10 shrink-0 text-center">
                      <span className="block text-xs text-muted uppercase">{format(parseISO(s.date), 'EEE')}</span>
                      <span className="block text-xl font-semibold tabular-nums">{format(parseISO(s.date), 'd')}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {t ? `Workout ${t.code} · ${t.name}` : 'Workout'}
                      </span>
                      <span className="block text-sm text-muted">
                        {s.status === 'in_progress' ? <span className="text-accent">In progress</span> : details.join(' · ')}
                      </span>
                    </span>
                    <ChevronIcon width={18} height={18} className="shrink-0 -rotate-90 text-muted" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
