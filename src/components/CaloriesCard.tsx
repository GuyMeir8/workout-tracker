import { useNavigate } from 'react-router';
import { currentAge } from '../domain/body';
import { ASSUMED_STEPS, CALORIES_MIN_AGE, estimateCalories } from '../domain/calories';
import { formatSteps } from '../domain/steps';
import type { Activity, DateKey, Session, Settings, StepsEntry } from '../domain/types';
import { ActivityIcon } from './activityIcons';
import { LinkRow } from './ui';

const kcal = (n: number) => n.toLocaleString('en-US');

/** Progress tab: estimated calories burned per day in the period, as a range with its parts. */
export function CaloriesCard({
  settings,
  weight,
  sessions,
  activities,
  steps,
  from,
  today,
}: {
  settings: Settings | undefined;
  weight: number | null;
  sessions: readonly Session[];
  activities: readonly Activity[];
  steps: readonly StepsEntry[];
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

  const e = estimateCalories({ body: { sex, heightCm, age, kg: weight }, sessions, activities, steps, from, today });
  const stepsNote =
    e.stepDays === e.days
      ? null
      : e.stepDays > 0
        ? `Steps are logged on ${e.stepDays} of ${e.days} days; the other days use their average.`
        : steps.some((s) => !s.deletedAt)
          ? 'No steps logged in this period, so your usual average is used.'
          : `No steps logged yet, so ${formatSteps(ASSUMED_STEPS)} a day is assumed.`;

  return (
    <>
      <div className="rounded-2xl bg-surface p-4">
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums">~{kcal(e.total)}</span>
          <span className="text-sm text-muted">kcal a day</span>
        </div>
        <p className="mt-1 text-sm">
          Likely between <span className="font-semibold tabular-nums">{kcal(e.low)}</span> and{' '}
          <span className="font-semibold tabular-nums">{kcal(e.high)}</span>
        </p>
        <ul className="mt-3 space-y-2 border-t border-line pt-3">
          {e.parts.map((p) => (
            <li key={p.key} className="flex items-center gap-2 text-sm">
              <ActivityIcon icon={p.icon ?? 'cardio'} size={16} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1">{p.name}</span>
              <span className="font-semibold tabular-nums">{kcal(Math.max(5, Math.round(p.kcal / 5) * 5))}</span>
            </li>
          ))}
        </ul>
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
