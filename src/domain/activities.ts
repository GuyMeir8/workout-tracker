import type { Activity, CustomActivityType } from './types';

/**
 * Activity types live in code: to add one (e.g. cycling), add an entry here.
 * Type-specific values are stored in `Activity.data` under each field's key.
 */
export interface ActivityField {
  key: string;
  label: string;
  kind: 'number' | 'text';
  unit?: string;
  /** Text fields: quick picks. */
  suggestions?: string[];
}

export interface ActivityType {
  id: string;
  name: string;
  /** Icon key, see ACTIVITY_ICONS in components/activityIcons. */
  icon: string;
  fields: ActivityField[];
  /** Short details for lists, e.g. "5.2 km · 6:10 /km". */
  details: (a: Pick<Activity, 'durationSec' | 'data'>) => string[];
}

const DISTANCE: ActivityField = { key: 'distanceKm', label: 'Distance', kind: 'number', unit: 'km' };

function distanceDetails(a: Pick<Activity, 'durationSec' | 'data'>): string[] {
  const km = num(a.data.distanceKm);
  const pace = paceSecPerKm(a.durationSec, km);
  return [km ? `${formatKm(km)} km` : null, pace ? `${formatPace(pace)} /km` : null].filter(Boolean) as string[];
}

/** Built-in types. The user's own types (e.g. Bouldering) live in settings, see registerCustomActivityTypes. */
export const ACTIVITY_TYPES: ActivityType[] = [
  {
    id: 'walk',
    name: 'Walking',
    icon: 'walk',
    fields: [DISTANCE],
    details: distanceDetails,
  },
  {
    id: 'yoga',
    name: 'Yoga',
    icon: 'yoga',
    fields: [
      {
        key: 'style',
        label: 'Style',
        kind: 'text',
        suggestions: ['Vinyasa', 'Hatha', 'Iyengar', 'Yin', 'Power', 'Ashtanga', 'Stretching'],
      },
    ],
    details: (a) => (typeof a.data.style === 'string' && a.data.style ? [a.data.style] : []),
  },
];

/** No longer offered or shown. Old entries stay stored: the cloud backup is shared with another app that still uses them. */
const RETIRED_TYPES: ActivityType[] = [
  {
    id: 'run',
    name: 'Running',
    icon: 'run',
    fields: [DISTANCE],
    details: distanceDetails,
  },
];

let custom: ActivityType[] = [];

export function customToType(c: CustomActivityType): ActivityType {
  return {
    id: c.id,
    name: c.name,
    icon: c.icon,
    fields: c.distance ? [DISTANCE] : [],
    details: c.distance ? distanceDetails : () => [],
  };
}

/** Makes the user's own activity types known to every screen (called when settings load). */
export function registerCustomActivityTypes(list: readonly CustomActivityType[] | undefined) {
  custom = (list ?? []).filter((c) => !ACTIVITY_TYPES.some((t) => t.id === c.id)).map(customToType);
}

/** Activities to show: not deleted, and not of a type that was removed from the app. */
export function shownActivities(list: readonly Activity[]): Activity[] {
  return list.filter((a) => !a.deletedAt && !RETIRED_TYPES.some((t) => t.id === a.typeId));
}

/** The types to choose from: built-in ones followed by the user's own. */
export function allActivityTypes(): ActivityType[] {
  return [...ACTIVITY_TYPES, ...custom];
}

export function activityType(id: string): ActivityType {
  return [...allActivityTypes(), ...RETIRED_TYPES].find((t) => t.id === id) ?? { id, name: 'Activity', icon: 'activity', fields: [], details: () => [] };
}

// ---------------------------------------------------------------------------
// Today screen cards
// ---------------------------------------------------------------------------

/** The strength-workout card; every other card id is an activity type id. */
export const STRENGTH_CARD = 'strength';
export const DEFAULT_TODAY_CARDS = [STRENGTH_CARD, 'yoga'];

/** The cards to show, dropping ids that no longer exist. */
export function todayCards(ids: readonly string[] | undefined): string[] {
  const known = new Set([STRENGTH_CARD, ...allActivityTypes().map((t) => t.id)]);
  const out = (ids ?? DEFAULT_TODAY_CARDS).filter((id, i, all) => known.has(id) && all.indexOf(id) === i);
  return out;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

export function paceSecPerKm(durationSec: number, km: number | null): number | null {
  return km && durationSec > 0 ? durationSec / km : null;
}

/** 370 → "6:10" */
export function formatPace(secPerKm: number): string {
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatKm(km: number): string {
  return String(Math.round(km * 100) / 100);
}

/** 1500 → "25 min", 3930 → "1 h 5 min", 95 → "1 min 35 s" */
export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  if (m < 10 && s) return m ? `${m} min ${s} s` : `${s} s`;
  return `${m} min`;
}

/** "Running", "Yoga · Vinyasa" etc. are built from the type name and details. */
export function activitySummary(a: Pick<Activity, 'typeId' | 'durationSec' | 'data'>): { title: string; details: string } {
  const t = activityType(a.typeId);
  return { title: t.name, details: [formatDuration(a.durationSec), ...t.details(a)].join(' · ') };
}
