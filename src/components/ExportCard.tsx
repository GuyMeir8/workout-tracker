import { useState } from 'react';
import { db } from '../db/db';
import { loadActivities } from '../db/log';
import { downloadFile } from '../db/edit';
import { activitiesCsv, stepsCsv, weightsCsv, workoutsCsv } from '../domain/csv';
import { todayKey } from '../domain/dates';

type Kind = 'workouts' | 'activities' | 'weight' | 'steps';

const BUTTONS: { kind: Kind; label: string }[] = [
  { kind: 'workouts', label: 'Workouts' },
  { kind: 'activities', label: 'Activities' },
  { kind: 'weight', label: 'Weight' },
  { kind: 'steps', label: 'Steps' },
];

async function build(kind: Kind): Promise<string> {
  if (kind === 'workouts') {
    const [sessions, exercises, templates] = await Promise.all([
      db.sessions.toArray(),
      db.exercises.toArray(),
      db.templates.toArray(),
    ]);
    return workoutsCsv(sessions, exercises, templates);
  }
  if (kind === 'activities') return activitiesCsv(await loadActivities());
  if (kind === 'steps') return stepsCsv(await db.steps.toArray());
  return weightsCsv(await db.weights.toArray());
}

/** Settings card: download workouts, activities, weight or steps as a spreadsheet (CSV) file. */
export function ExportCard() {
  const [message, setMessage] = useState<string | null>(null);

  const save = async (kind: Kind) => {
    downloadFile(`${kind}-${todayKey()}.csv`, await build(kind), 'text/csv;charset=utf-8');
    setMessage(`${kind}-${todayKey()}.csv saved to your Downloads folder.`);
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        {BUTTONS.map((b) => (
          <button
            key={b.kind}
            type="button"
            onClick={() => void save(b.kind)}
            className="h-12 rounded-2xl bg-surface text-sm font-medium active:bg-surface-2"
          >
            {b.label}
          </button>
        ))}
      </div>
      {message && <p className="mt-2 text-sm text-accent">{message}</p>}
      <p className="mt-2 text-xs text-muted">
        Opens in Excel or Google Sheets. Workouts have one row per set. For restoring data, use the backup file above.
      </p>
    </div>
  );
}
