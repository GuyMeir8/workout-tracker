import { useEffect, useState } from 'react';
import { updateSettings } from '../hooks/useAppData';
import { AGE_YEARS, currentAge, HEIGHT_CM, parseBodyNumber } from '../domain/body';
import { todayKey } from '../domain/dates';
import type { Settings, Sex } from '../domain/types';
import { NumberInput } from './NumberInput';
import { Segmented } from './ui';

const SEX_OPTIONS: { value: Sex | ''; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
];

/** A labelled number box that saves when the number pad closes. */
function BodyNumberRow({
  label,
  unit,
  saved,
  range,
  onSave,
  inputId,
  next,
}: {
  label: string;
  unit: string;
  saved: number | null;
  range: { min: number; max: number };
  onSave: (n: number | null) => void;
  inputId: string;
  next?: string;
}) {
  const [text, setText] = useState(saved?.toString() ?? '');
  const [error, setError] = useState(false);
  useEffect(() => setText(saved?.toString() ?? ''), [saved]);

  const commit = () => {
    const n = parseBodyNumber(text, range);
    setError(n === undefined);
    if (n !== undefined && n !== saved) onSave(n);
  };

  return (
    <div className="rounded-2xl bg-surface p-2 pl-4">
      <div className="flex items-center justify-between gap-3">
        <span>{label}</span>
        <span className="flex items-center gap-2">
          <NumberInput
            label={label}
            inputId={inputId}
            next={next}
            maxDigits={3}
            placeholder="Not set"
            value={text}
            onChange={(v) => {
              setText(v);
              setError(false);
            }}
            onCommit={commit}
            className="h-12 w-24 justify-center rounded-xl border border-edge bg-surface-2 px-3 text-base font-semibold"
          />
          <span className="w-10 text-sm text-muted">{unit}</span>
        </span>
      </div>
      {error && (
        <p role="alert" className="mt-1 pb-1 text-sm">
          Not saved. Enter a number from {range.min} to {range.max}.
        </p>
      )}
    </div>
  );
}

/** Settings: sex, height and age. All optional. */
export function AboutYouCard({ settings }: { settings: Settings }) {
  const age = currentAge(settings.age, todayKey());
  return (
    <div className="space-y-2">
      <Segmented<Sex | ''>
        value={settings.sex ?? ''}
        options={SEX_OPTIONS}
        onChange={(sex) => sex && updateSettings({ sex })}
      />
      <BodyNumberRow
        label="Height"
        unit="cm"
        saved={settings.heightCm ?? null}
        range={HEIGHT_CM}
        onSave={(n) => updateSettings({ heightCm: n ?? undefined })}
        inputId="body-height"
        next="body-age"
      />
      <BodyNumberRow
        label="Age"
        unit="years"
        saved={age}
        range={AGE_YEARS}
        onSave={(n) => updateSettings({ age: n === null ? undefined : { years: n, on: todayKey() } })}
        inputId="body-age"
      />
      <p className="text-xs text-muted">Your age goes up by itself, one year after the day you enter it.</p>
    </div>
  );
}
