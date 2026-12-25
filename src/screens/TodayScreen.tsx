import { useState, type CSSProperties, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router';
import { format, parseISO } from 'date-fns';
import { Pencil } from 'lucide-react';
import { db } from '../db/db';
import { loadActivities } from '../db/log';
import { activitySummary, activityType, STRENGTH_CARD, todayCards } from '../domain/activities';
import { weightId } from '../domain/weight';
import { WeightSheet } from './WeightScreen';
import { StepsSheet } from './StepsScreen';
import { formatSteps, stepsId } from '../domain/steps';
import { useTodayData } from '../hooks/useAppData';
import { isTrainingDay, todayKey } from '../domain/dates';
import { formatTarget } from '../domain/format';
import { loggedSetCount } from '../domain/session';
import type { Activity, WorkoutTemplate } from '../domain/types';
import { startSession } from '../db/sessions';
import { unlockAudio } from '../lib/feedback';
import { Sheet } from '../components/Sheet';
import { CheckIcon, SwapIcon } from '../components/icons';
import { ActivityIcon } from '../components/activityIcons';

const workoutTitle = (t: WorkoutTemplate) => `Workout ${t.code}`;

const primaryButton =
  'h-14 w-full rounded-2xl bg-accent text-base font-semibold text-accent-fg transition-opacity active:opacity-90 disabled:opacity-40';

/** One big tappable card on the Today screen. */
function ChoiceCard({
  icon,
  title,
  detail,
  badge,
  color,
  highlight,
  onClick,
}: {
  icon: string;
  title: string;
  detail: ReactNode;
  badge?: string;
  color: string;
  highlight?: boolean;
  onClick: () => void;
}) {
  const style = {
    '--card': color,
    backgroundImage: 'radial-gradient(120% 90% at 100% 0%, color-mix(in srgb, var(--card) 16%, transparent), transparent 60%)',
    ...(highlight ? { borderColor: 'var(--card)' } : {}),
  } as CSSProperties;
  return (
    <button
      type="button"
      onClick={onClick}
      style={style}
      className="relative flex min-h-40 flex-col justify-between rounded-3xl bg-surface p-4 text-left transition-transform active:scale-[0.98]"
    >
      <span
        className="grid h-12 w-12 place-items-center rounded-2xl"
        style={{ background: 'color-mix(in srgb, var(--card) 18%, transparent)', color: 'var(--card)' }}
      >
        <ActivityIcon icon={icon} size={26} />
      </span>
      {badge && (
        <span
          className="absolute top-4 right-4 flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
          style={{ background: 'color-mix(in srgb, var(--card) 18%, transparent)', color: 'var(--card)' }}
        >
          {badge === 'Done' && <CheckIcon width={14} height={14} />}
          {badge}
        </span>
      )}
      <span className="mt-4 block min-w-0">
        <span className="block text-lg leading-tight font-semibold">{title}</span>
        <span className="mt-1 line-clamp-2 block min-h-[2.75em] text-sm leading-snug text-muted">{detail}</span>
      </span>
    </button>
  );
}

export function TodayScreen() {
  const navigate = useNavigate();
  const data = useTodayData();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [starting, setStarting] = useState(false);
  const [logWeight, setLogWeight] = useState(false);
  const [logSteps, setLogSteps] = useState(false);
  const today = todayKey();
  const extras = useLiveQuery(async () => {
    const [activities, weight, steps] = await Promise.all([
      loadActivities(),
      db.weights.get(weightId(today)),
      db.steps.get(stepsId(today)),
    ]);
    const live = activities.filter((a) => !a.deletedAt);
    const lastByType = new Map<string, Activity>();
    for (const a of live) {
      const prev = lastByType.get(a.typeId);
      if (!prev || a.date + a.createdAt > prev.date + prev.createdAt) lastByType.set(a.typeId, a);
    }
    return {
      todays: live.filter((a) => a.date === today).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)),
      lastByType,
      weight: weight && !weight.deletedAt ? weight : null,
      steps: steps && !steps.deletedAt ? steps : null,
    };
  }, [today]);

  if (data === undefined || extras === undefined) return null; // loading (a few ms)
  if (data === null) return <p className="p-6 text-muted">Setting things up…</p>;

  const { settings, templates, exerciseById, nextTemplateId, inProgress, doneToday } = data;
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const restDay = !isTrainingDay(today, settings.trainingDays);
  const suggested = templateById.get(nextTemplateId ?? '') ?? templates[0];
  const template = templateById.get(chosenId ?? '') ?? suggested;
  const cards = todayCards(settings.todayCards);

  const start = async () => {
    if (!template || starting) return;
    unlockAudio();
    setStarting(true);
    try {
      const id = await startSession(template.id);
      navigate(`/session/${id}`);
    } finally {
      setStarting(false);
    }
  };

  const strengthCard = () => {
    const running = inProgress ? templateById.get(inProgress.templateId) : null;
    let detail: ReactNode = 'Add a workout in Settings';
    if (inProgress) detail = `${running ? workoutTitle(running) : 'Workout'} · tap to continue`;
    else if (suggested) detail = `Next: ${workoutTitle(suggested)} · ${suggested.name}`;
    return (
      <ChoiceCard
        key={STRENGTH_CARD}
        icon="strength"
        title="Resistance training"
        detail={detail}
        color="var(--chart-workout)"
        badge={inProgress ? 'In progress' : doneToday.length ? 'Done' : undefined}
        highlight={!!inProgress}
        onClick={() => {
          if (inProgress) navigate(`/session/${inProgress.id}`);
          else if (template) {
            setSwitching(false);
            setPreview(true);
          } else navigate('/settings');
        }}
      />
    );
  };

  const activityCard = (typeId: string) => {
    const t = activityType(typeId);
    const last = extras.lastByType.get(typeId);
    const doneNow = extras.todays.some((a) => a.typeId === typeId);
    return (
      <ChoiceCard
        key={typeId}
        icon={t.icon}
        title={t.name}
        detail={last ? `Last: ${last.date === today ? 'today' : format(parseISO(last.date), 'MMM d')}` : 'Not logged yet'}
        color="var(--chart-activity)"
        badge={doneNow ? 'Done' : undefined}
        onClick={() => navigate(`/activity/new?type=${encodeURIComponent(typeId)}`)}
      />
    );
  };

  const logged = doneToday.length > 0 || extras.todays.length > 0 || !!extras.weight || !!extras.steps;

  return (
    <div className="animate-rise-in">
      <p className="text-sm text-muted">{format(new Date(), 'EEEE, d MMMM')}</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight">What are you doing today?</h1>
      {restDay && <p className="mt-1 text-sm text-muted">It's a rest day. Pick a card if you want to train anyway.</p>}

      <div className="mt-6 grid grid-cols-2 gap-3">
        {cards.map((id) => (id === STRENGTH_CARD ? strengthCard() : activityCard(id)))}
      </div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={() => navigate('/today-cards')}
          className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-muted active:bg-surface"
        >
          <Pencil size={15} aria-hidden="true" />
          Edit cards
        </button>
      </div>

      <section className="mt-6">
        <h2 className="mb-3 text-xs font-semibold tracking-widest text-muted uppercase">Logged today</h2>
        {logged && (
          <ul className="mb-2 space-y-2">
            {doneToday.map((s) => {
              const t = templateById.get(s.templateId);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/session/${s.id}`)}
                    className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-surface px-4 py-2 text-left active:bg-surface-2"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-workout" />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{t ? workoutTitle(t) : 'Workout'}</span>
                      {t && <span className="text-muted"> – {t.name}</span>}
                    </span>
                    <span className="text-sm text-muted tabular-nums">{loggedSetCount(s)} sets</span>
                  </button>
                </li>
              );
            })}
            {extras.todays.map((a) => {
              const sum = activitySummary(a);
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/activity/${a.id}`)}
                    className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-surface px-4 py-2 text-left active:bg-surface-2"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-activity" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{sum.title}</span>
                      <span className="block truncate text-sm text-muted">{sum.details}</span>
                    </span>
                  </button>
                </li>
              );
            })}
            {extras.weight && (
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/weight')}
                  className="flex h-14 w-full items-center justify-between rounded-2xl bg-surface px-4 text-left active:bg-surface-2"
                >
                  <span className="font-medium">Weight</span>
                  <span className="text-muted tabular-nums">{extras.weight.kg} kg</span>
                </button>
              </li>
            )}
            {extras.steps && (
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/steps')}
                  className="flex h-14 w-full items-center justify-between rounded-2xl bg-surface px-4 text-left active:bg-surface-2"
                >
                  <span className="font-medium">Steps</span>
                  <span className="text-muted tabular-nums">{formatSteps(extras.steps.steps)}</span>
                </button>
              </li>
            )}
          </ul>
        )}
        {(!extras.weight || !extras.steps) && (
          <div className="flex gap-2">
            {!extras.weight && (
              <button
                type="button"
                onClick={() => setLogWeight(true)}
                className="h-12 flex-1 rounded-2xl bg-surface text-sm font-medium active:bg-surface-2"
              >
                + Weight
              </button>
            )}
            {!extras.steps && (
              <button
                type="button"
                onClick={() => setLogSteps(true)}
                className="h-12 flex-1 rounded-2xl bg-surface text-sm font-medium active:bg-surface-2"
              >
                + Steps
              </button>
            )}
          </div>
        )}
        {!logged && <p className="mt-2 text-xs text-muted">Workouts and activities you log today show up here.</p>}
      </section>

      <WeightSheet open={logWeight} onClose={() => setLogWeight(false)} />
      <StepsSheet open={logSteps} onClose={() => setLogSteps(false)} />

      <Sheet
        open={preview && !!template}
        title={switching ? "Choose today's workout" : template?.id === suggested?.id ? 'Up next' : 'Switched'}
        onClose={() => setPreview(false)}
      >
        {template && !switching && (
          <>
            <h3 className="text-2xl font-semibold tracking-tight">
              {workoutTitle(template)} <span className="text-muted">– {template.name}</span>
            </h3>
            <div className="mt-4 max-h-[45vh] space-y-2 overflow-y-auto">
              {template.warmup.length > 0 && (
                <div className="rounded-2xl bg-surface-2 px-4 py-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-medium">Warm-up</span>
                    <span className="text-sm text-muted">{template.warmup.length} items</span>
                  </div>
                  <p className="mt-1 truncate text-sm text-muted">{template.warmup.map((w) => w.label).join(' · ')}</p>
                </div>
              )}
              <ol className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
                {template.exercises.map((te) => {
                  const ex = exerciseById.get(te.exerciseId);
                  if (!ex) return null;
                  return (
                    <li key={te.id} className="flex items-baseline justify-between gap-4 px-4 py-3">
                      <span className="font-medium">{ex.name}</span>
                      <span className="shrink-0 text-sm text-muted tabular-nums">
                        {formatTarget(te.target, ex.kind, ex.unilateral)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
            <button type="button" onClick={start} disabled={starting} className={`mt-5 ${primaryButton}`}>
              Start workout
            </button>
            <button
              type="button"
              onClick={() => setSwitching(true)}
              className="mx-auto mt-2 flex h-12 items-center gap-2 px-4 text-sm font-medium text-muted transition-colors active:text-fg"
            >
              <SwapIcon width={18} height={18} />
              Switch workout
            </button>
          </>
        )}
        {switching && (
          <ul className="space-y-2">
            {templates.map((t) => {
              const selected = t.id === template?.id;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setChosenId(t.id === suggested?.id ? null : t.id);
                      setSwitching(false);
                    }}
                    className={`flex h-16 w-full items-center justify-between rounded-2xl px-4 text-left transition-colors ${
                      selected ? 'bg-accent-soft' : 'bg-surface-2 active:bg-line'
                    }`}
                  >
                    <span>
                      <span className="font-semibold">{workoutTitle(t)}</span>
                      <span className="text-muted"> – {t.name}</span>
                      {t.id === suggested?.id && <span className="ml-2 text-xs font-medium text-accent">Up next</span>}
                    </span>
                    {selected && <CheckIcon className="text-accent" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Sheet>
    </div>
  );
}
