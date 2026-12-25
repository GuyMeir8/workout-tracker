import { useNavigate } from 'react-router';
import { currentAge } from '../domain/body';
import { ASSUMED_STEPS, CALORIES_MIN_AGE, estimateCalories } from '../domain/calories';
import { formatSteps } from '../domain/steps';
import type { Activity, DateKey, Exercise, Session, Settings, StepsEntry, WorkoutTemplate } from '../domain/types';
import { ActivityIcon } from './activityIcons';
import { LinkRow } from './ui';

const kcal = (n: number) => n.toLocaleString('en-US');
/** Rounded to 5, never 0. */
const round5 = (n: number) => kcal(Math.max(5, Math.round(n / 5) * 5));

/** Progress tab: estimated calories burned per day in the period, as a range with its parts. */
export function CaloriesCard({
  settings,
  weight,
  sessions,
  activities,
  steps,
  exercises,
  templates,
  from,
  today,
}: {
  settings: Settings | undefined;
  weight: number | null;
  sessions: readonly Session[];
  activities: readonly Activity[];
  steps: readonly StepsEntry[];
  exercises: readonly Exercise[];
  templates: readonly WorkoutTemplate[];
  from: DateKey;
  today: DateKey;
}) {
  const navigate = useNavigate();
  const age = currentAge(settings?.age, today);
  const sex = settings?.sex;
  const heightCm = settings?.heightCm;

  if (!sex || !heightCm || age === null) {
    return (
      <LinkRow onClick={() => navigate('/settings')} detail="Settings">
        <span className="block font-medium">Add your sex, height and age</span>
        <span className="block text-xs text-muted">Needed to estimate the calories you burn</span>
      </LinkRow>
    );
  }
  if (weight === null) {
    return (
      <LinkRow onClick={() => navigate('/weight')} detail="Weight">
        <span className="block font-medium">Log your weight</span>
        <span className="block text-xs text-muted">Needed to estimate the calories you burn</span>
      </LinkRow>
    );
  }
  if (age < CALORIES_MIN_AGE) {
    return <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted">The calorie estimate only works for adults.</p>;
  }

  const e = estimateCalories({
    body: { sex, heightCm, age, kg: weight },
    sessions,
    activities,
    steps,
    exercises,
    templates,
    settings,
    from,
    today,
  });
  const stepsNote =
    e.stepDays === e.days
      ? null
      : !steps.some((s) => !s.deletedAt)
        ? `No steps logged yet, so ${formatSteps(ASSUMED_STEPS)} a day is assumed.`
        : [
            `Steps are logged on ${e.stepDays} of ${e.days} days.`,
            e.assumedWeekendDays > 0 && `Fridays and Saturdays without steps count as ${formatSteps(ASSUMED_STEPS)}.`,
            e.stepDays + e.assumedWeekendDays < e.days && 'Other missing days use your Sunday to Thursday average.',
          ]
            .filter(Boolean)
            .join(' ');

  return (
    <>
      <div className="rounded-2xl bg-surface p-4">
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums">~{kcal(e.total)}</span>
          <span className="text-sm text-muted">kcal a day</span>
        </div>
        <p className="mt-1 text-sm">
          Likely between <span className="font-semibold tabular-nums">{kcal(e.low)}</span> and{' '}
          <span className="font-semibold tabular-nums">{kcal(e.high)}</span> (about a 2 in 3 chance)
        </p>
        <ul className="mt-3 space-y-3 border-t border-line pt-3">
          {e.parts.map((p) => (
            <li key={p.key} className="flex items-start gap-2 text-sm">
              <ActivityIcon icon={p.icon ?? 'cardio'} size={16} className="mt-0.5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block">{p.name}</span>
                <span className="block text-xs text-muted">{p.detail}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block font-semibold">{round5(p.kcal)}</span>
                <span className="block text-xs text-muted">± {round5(p.error)}</span>
              </span>
            </li>
          ))}
        </ul>
        <details className="mt-4 rounded-xl border border-edge px-3">
          <summary className="flex h-11 cursor-pointer items-center text-sm font-medium">How this is worked out</summary>
          <ul className="list-disc space-y-2 pb-3 pl-4 text-xs">
            <li>Nothing counts twice: the resting and sitting parts have no walking in them, and steps from logged activities such as walks and ball games are taken off your daily steps.</li>
            <li>Workouts count every rep, second held, side and warm-up you logged. Push-ups, squats and heel raises use lab measurements; the other exercises are estimated from those, so they are less certain.</li>
            <li>Longer rests add very little: recovering from a set is already part of its reps.</li>
            <li>Yoga goes by the style you logged. Iyengar uses a measured 90-minute practice.</li>
            <li>Workouts and activities show only what they add on top of resting.</li>
            <li>± is the likely error of each part. Errors partly cancel out, so the total is more certain than all of them added up.</li>
          </ul>
        </details>
      </div>
      <p className="mt-2 text-xs text-muted">
        {e.todayOnly
          ? 'Only today so far; it gets better after a few full days.'
          : `Average of ${e.days} full day${e.days === 1 ? '' : 's'}, not counting today.`}{' '}
        {stepsNote} An estimate from formulas, not a measurement.
      </p>
    </>
  );
}
