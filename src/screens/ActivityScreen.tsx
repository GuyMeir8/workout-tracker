import { useEffect, useRef, useState } from "react";
import { useBlocker, useParams, useSearchParams } from "react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { deleteActivity, loadActivities, saveActivity } from "../db/log";
import { todayKey } from "../domain/dates";
import {
  activityType,
  allActivityTypes,
  formatPace,
  paceSecPerKm,
} from "../domain/activities";
import type { Activity } from "../domain/types";
import { Sheet } from "../components/Sheet";
import { PageHeader, useGoBack } from "../components/ui";
import { ActivityIcon } from "../components/activityIcons";
import { NumberInput } from "../components/NumberInput";

interface Draft {
  typeId: string;
  date: string;
  min: string;
  sec: string;
  fields: Record<string, string>;
  notes: string;
}

function toDraft(
  a: Pick<Activity, "typeId" | "date" | "durationSec" | "data" | "notes">,
): Draft {
  return {
    typeId: a.typeId,
    date: a.date,
    min: a.durationSec ? String(Math.floor(a.durationSec / 60)) : "",
    sec: a.durationSec % 60 ? String(a.durationSec % 60) : "",
    fields: Object.fromEntries(
      Object.entries(a.data).map(([k, v]) => [k, String(v)]),
    ),
    notes: a.notes ?? "",
  };
}

const parseNum = (s: string) => Number(s.replace(",", "."));

const inputClass =
  "h-12 w-full min-w-0 rounded-xl border border-edge bg-surface-2 px-3 text-base placeholder:text-muted focus:border-accent focus:outline-none";

/** Log a new activity (`/activity/new?type=yoga`) or edit one (`/activity/:id`). */
export function ActivityScreen() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const goBack = useGoBack("/history");
  const isNew = id === "new";
  const existing = useLiveQuery(
    async () => (isNew ? null : ((await db.activities.get(id ?? "")) ?? null)),
    [id],
  );
  // New logs start with the distance and text fields (like yoga style) of
  // your last activity of the same type.
  const lastFields = useLiveQuery(async () => {
    if (!isNew) return {};
    const out: Record<string, Record<string, string>> = {};
    const all = await loadActivities();
    all.sort((a, b) => (a.date + a.createdAt < b.date + b.createdAt ? -1 : 1));
    for (const a of all) {
      for (const [k, v] of Object.entries(a.data)) {
        if (typeof v === "string" ? !v.trim() : k !== "distanceKm") continue;
        (out[a.typeId] ??= {})[k] = String(v);
      }
    }
    return out;
  }, [isNew]);
  const [showNotes, setShowNotes] = useState(false);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const [draft, setDraft] = useState<Draft | null>(null);
  const saved = useRef<Draft | null>(null);
  const leaving = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (draft || existing === undefined || lastFields === undefined) return;
    const types = allActivityTypes();
    const typeId = (types.find((t) => t.id === params.get("type")) ?? types[0])
      .id;
    const start =
      existing ??
      ({
        typeId,
        date: params.get("date") ?? todayKey(),
        durationSec: 0,
        data: (lastFields[typeId] ?? {}) as Activity["data"],
        notes: "",
      } as const);
    const d = toDraft(start);
    saved.current = d;
    setDraft(d);
  }, [existing, draft, params, lastFields]);

  const dirty =
    !!draft && JSON.stringify(draft) !== JSON.stringify(saved.current);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      !leaving.current &&
      currentLocation.pathname !== nextLocation.pathname,
  );

  if (existing === undefined || !draft) return null;
  if (
    !isNew &&
    (existing === null || (existing.deletedAt && !leaving.current))
  ) {
    return (
      <div>
        <PageHeader title="Activity" fallback="/history" />
        <p className="mt-6 text-muted">This activity was deleted.</p>
      </div>
    );
  }

  const type = activityType(draft.typeId);
  const durationSec = Math.round(
    (parseNum(draft.min || "0") || 0) * 60 + (parseNum(draft.sec || "0") || 0),
  );
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setField = (key: string, v: string) =>
    set({ fields: { ...draft.fields, [key]: v } });

  // Seconds only matter for pace; yoga and the like are logged in minutes.
  const showSec =
    type.fields.some((f) => f.key === "distanceKm") || !!draft.sec;
  const km = type.fields.some((f) => f.key === "distanceKm")
    ? parseNum(draft.fields.distanceKm ?? "")
    : NaN;
  const pace = Number.isFinite(km) ? paceSecPerKm(durationSec, km) : null;

  const numbersOk = type.fields
    .filter((f) => f.kind === "number")
    .every(
      (f) =>
        !draft.fields[f.key] ||
        (Number.isFinite(parseNum(draft.fields[f.key])) &&
          parseNum(draft.fields[f.key]) >= 0),
    );
  const valid =
    durationSec > 0 && !!draft.date && draft.date <= todayKey() && numbersOk;

  const persist = async () => {
    const data: Activity["data"] = {};
    for (const f of type.fields) {
      const v = (draft.fields[f.key] ?? "").trim();
      if (!v) continue;
      data[f.key] = f.kind === "number" ? parseNum(v) : v;
    }
    await saveActivity(
      {
        typeId: draft.typeId,
        date: draft.date,
        durationSec,
        data,
        notes: draft.notes.trim() || undefined,
      },
      isNew ? undefined : id,
    );
  };

  const save = async () => {
    if (!valid) return;
    await persist();
    leaving.current = true;
    saved.current = draft;
    goBack();
  };

  const renderField = (f: (typeof type.fields)[number]) => (
    <div key={f.key}>
      <span className="mb-1.5 block text-sm text-muted">{f.label}</span>
      <label className="flex items-center gap-2">
        {f.kind === "number" ? (
          <NumberInput
            label={f.label}
            decimal
            maxDigits={3}
            value={draft.fields[f.key] ?? ""}
            onChange={(v) => setField(f.key, v)}
            next="activity-min"
            placeholder=""
            className={inputClass}
          />
        ) : (
          <input
            autoComplete="off"
            aria-label={f.label}
            value={draft.fields[f.key] ?? ""}
            onChange={(e) => setField(f.key, e.target.value)}
            className={inputClass}
          />
        )}
        {f.unit && <span className="text-sm text-muted">{f.unit}</span>}
      </label>
      {f.suggestions && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {f.suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setField(f.key, s)}
              className={`h-9 rounded-full px-3 text-sm ${
                draft.fields[f.key] === s
                  ? "bg-accent-soft text-accent"
                  : "bg-surface text-muted"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="pb-12">
      <PageHeader
        title={isNew ? `Log ${type.name.toLowerCase()}` : type.name}
        fallback="/history"
      />

      {isNew && !params.get("type") && (
        <div className="mt-5 flex flex-wrap gap-2">
          {allActivityTypes().map((t) => {
            const on = draft.typeId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set({
                    typeId: t.id,
                    fields: {
                      ...lastFields?.[t.id],
                      ...Object.fromEntries(
                        Object.entries(draft.fields).filter(([, v]) => v),
                      ),
                    },
                  })
                }
                className={`flex h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-medium ${
                  on
                    ? "border-activity bg-surface-2 text-fg"
                    : "border-edge text-muted"
                }`}
              >
                <ActivityIcon
                  icon={t.icon}
                  size={16}
                  className={on ? "text-activity" : ""}
                />
                {t.name}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-5 space-y-4">
        {type.fields.filter((f) => f.kind === "number").map(renderField)}

        <div>
          <span className="mb-1.5 block text-sm text-muted">Duration</span>
          <div className="flex gap-2">
            <label className="flex flex-1 items-center gap-2">
              <NumberInput
                label="Minutes"
                inputId="activity-min"
                next={showSec ? "activity-sec" : undefined}
                autoFocus={isNew}
                maxDigits={3}
                value={draft.min}
                onChange={(v) => set({ min: v })}
                className={inputClass}
              />
              <span className="text-sm text-muted">min</span>
            </label>
            {showSec && (
              <label className="flex flex-1 items-center gap-2">
                <NumberInput
                  label="Seconds"
                  inputId="activity-sec"
                  maxDigits={2}
                  value={draft.sec}
                  onChange={(v) => set({ sec: v })}
                  className={inputClass}
                />
                <span className="text-sm text-muted">sec</span>
              </label>
            )}
          </div>
          {pace && (
            <p className="mt-2 text-sm text-muted">
              Pace:{" "}
              <span className="font-medium text-fg">
                {formatPace(pace)} /km
              </span>
            </p>
          )}
        </div>

        {type.fields.filter((f) => f.kind !== "number").map(renderField)}

        {/* Save sits right under the inputs so it stays visible above the phone keyboard. */}
        <button
          type="button"
          disabled={!valid}
          onClick={save}
          className="h-14 w-full rounded-2xl bg-accent text-base font-semibold text-accent-fg disabled:opacity-40"
        >
          Save
        </button>

        {showNotes || draft.notes ? (
          <div>
            <span className="mb-1.5 block text-sm text-muted">Notes</span>
            <textarea
              autoComplete="off"
              ref={notesRef}
              aria-label="Notes"
              value={draft.notes}
              rows={3}
              onChange={(e) => set({ notes: e.target.value })}
              className="w-full resize-none rounded-xl border border-edge bg-surface-2 px-3 py-2.5 text-base focus:border-accent focus:outline-none"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setShowNotes(true);
              setTimeout(() => notesRef.current?.focus(), 0);
            }}
            className="flex h-12 w-full items-center rounded-xl border border-dashed border-edge px-3 text-sm text-muted active:bg-surface"
          >
            + Add a note
          </button>
        )}

        <label className="flex h-12 items-center justify-between gap-3 rounded-xl bg-surface px-3">
          <span className="text-sm text-muted">Date</span>
          <input
            autoComplete="off"
            type="date"
            value={draft.date}
            max={todayKey()}
            onChange={(e) => set({ date: e.target.value })}
            className="bg-transparent text-right text-base focus:outline-none"
          />
        </label>

        {!isNew && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="h-12 w-full rounded-2xl text-sm font-medium text-red-400 active:bg-surface"
          >
            Delete activity
          </button>
        )}
      </div>

      <Sheet
        open={confirmDelete}
        title="Delete this activity?"
        onClose={() => setConfirmDelete(false)}
      >
        <div className="grid gap-2">
          <button
            type="button"
            onClick={async () => {
              leaving.current = true;
              await deleteActivity(id!);
              goBack();
            }}
            className="h-12 rounded-xl bg-surface-2 font-medium text-red-400"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(false)}
            className="h-12 rounded-xl font-medium text-muted"
          >
            Cancel
          </button>
        </div>
      </Sheet>

      <Sheet
        open={blocker.state === "blocked"}
        title="Leave without saving?"
        onClose={() => blocker.reset?.()}
      >
        <div className="grid gap-2">
          {valid && (
            <button
              type="button"
              onClick={async () => {
                await persist();
                blocker.proceed?.();
              }}
              className="h-12 rounded-xl bg-accent font-semibold text-accent-fg"
            >
              Save
            </button>
          )}
          <button
            type="button"
            onClick={() => blocker.proceed?.()}
            className="h-12 rounded-xl bg-surface-2 font-medium text-red-400"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={() => blocker.reset?.()}
            className="h-12 rounded-xl font-medium text-muted"
          >
            Keep editing
          </button>
        </div>
      </Sheet>
    </div>
  );
}
