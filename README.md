# Workout Tracker

A personal, offline-first workout tracker (PWA). React + TypeScript + Vite,
Tailwind, Dexie (IndexedDB). All data stays on the device.

## Run

```sh
npm install
npm run dev          # http://localhost:5173
npm run dev:phone    # also reachable from your phone on the same Wi-Fi
npm test             # unit tests
npm run build        # type check + production build into dist/
```

## Structure

```
src/
  domain/      pure logic, no UI or database
    types.ts         data model
    progression.ts   next-target rule (+ tests)
    rotation.ts      which workout is next (+ tests)
    dates.ts, format.ts, ids.ts
  db/          Dexie database and first-run seed data (+ tests)
  hooks/       live queries used by screens
  components/  shared UI (bottom nav, sheet, icons)
  screens/     one file per screen
```

## Rules

**Rotation.** The next workout is the one done least recently. A skipped or
swapped workout therefore comes up next. A session counts as done once one
set is logged. Days without training don't matter.

**Progression.** If every planned set hits its target (both sides for
unilateral exercises), add one step (default 1 rep / 5 s) to the last set
below the highest value: 4,4,4 → 4,4,5 → 4,5,5 → 5,5,5. Otherwise keep the
target. Targets can always be edited by hand.

**Calories.** Progress shows an estimated daily burn (`domain/calories.ts`),
built from separate parts, each with its own likely error: resting burn
(Mifflin-St Jeor), sitting and digesting (+25%, measured without steps),
standing and chores (+15%), steps, workouts and activities. A Friday or
Saturday without steps counts as 5,000. Workouts are
counted rep by rep from the logged sets (`domain/workoutEnergy.ts`). Sources
are in the comments of both files. Needs sex, height, age and weight.

## Backup & sync

Settings → **Sign in with Google** backs everything up to Firebase (project
`workout-tracker-b837c`, free Spark plan) and keeps devices in sync.

- Data lives at `users/{uid}/{table}/{id}` in Firestore. The security rules
  allow a signed-in person to read and write only their own `users/{uid}`.
- The phone's IndexedDB stays the source the app reads from, so everything
  works offline. Local writes are marked dirty (`src/db/syncTracking.ts`) and
  uploaded shortly after; downloads merge with "newest change wins"
  (`src/sync/merge.ts`).
- First sign-in on a device that only has the starter routine loads the
  account's data instead. Signing out uploads pending changes, then removes the
  account's data from the device.

### Sharing with friends (own Firebase)

The default backup (project `workout-tracker-b837c`) is meant for invited
accounts only; its Firestore rules list the allowed email addresses (kept
in the Firebase console, not in this repo). Anyone else can use the app
offline, or back up to their own free Firebase project: Settings → Backup &
sync → **Use your own Firebase** shows a step-by-step guide and takes the
pasted `firebaseConfig`, stored on that device only.
