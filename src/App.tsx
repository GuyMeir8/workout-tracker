import { useEffect } from 'react';
import { Outlet, Route, RouterProvider, createHashRouter, createRoutesFromElements } from 'react-router';
import { BottomNav } from './components/BottomNav';
import { useSettings } from './hooks/useAppData';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db/db';
import { registerCustomActivityTypes } from './domain/activities';
import { TodayCardsScreen } from './screens/TodayCardsScreen';
import { TodayScreen } from './screens/TodayScreen';
import { SessionScreen } from './screens/SessionScreen';
import { ReviewScreen } from './screens/ReviewScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { ExerciseProgressScreen, ProgressScreen } from './screens/ProgressScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { ExerciseScreen, ExercisesScreen } from './screens/ExercisesScreen';
import { WorkoutEditScreen } from './screens/WorkoutEditScreen';
import { OwnFirebaseScreen } from './screens/OwnFirebaseScreen';
import { ActivityScreen } from './screens/ActivityScreen';
import { WeightScreen } from './screens/WeightScreen';
import { StepsScreen } from './screens/StepsScreen';

/** Applies the chosen theme to <html> and the browser's theme colour. */
function useTheme() {
  const theme = useSettings()?.theme ?? 'dark';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0b0b0f' : '#f6f6f7');
  }, [theme]);
}

/** Main tabs: page content plus the bottom navigation. */
function TabsLayout() {
  return (
    <>
      <main className="mx-auto max-w-md px-5 pb-28" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 2rem)' }}>
        <Outlet />
      </main>
      <BottomNav />
    </>
  );
}

/** Full-screen pages (no bottom navigation), e.g. a workout in progress. */
function FullScreenLayout() {
  return (
    <main className="mx-auto max-w-md px-5">
      <Outlet />
    </main>
  );
}

// Hash routing works on GitHub Pages without server rewrites. A data router
// (rather than <HashRouter>) lets the workout editor warn about unsaved changes.
const router = createHashRouter(
  createRoutesFromElements(
    <>
      <Route element={<TabsLayout />}>
        <Route path="/" element={<TodayScreen />} />
        <Route path="/history" element={<HistoryScreen />} />
        <Route path="/progress" element={<ProgressScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
      </Route>
      <Route element={<FullScreenLayout />}>
        <Route path="/session/:id" element={<SessionScreen />} />
        <Route path="/session/:id/review" element={<ReviewScreen />} />
        <Route path="/exercises" element={<ExercisesScreen />} />
        <Route path="/exercises/:id" element={<ExerciseScreen />} />
        <Route path="/workouts/:id" element={<WorkoutEditScreen />} />
        <Route path="/progress/:id" element={<ExerciseProgressScreen />} />
        <Route path="/activity/:id" element={<ActivityScreen />} />
        <Route path="/weight" element={<WeightScreen />} />
        <Route path="/steps" element={<StepsScreen />} />
        <Route path="/own-firebase" element={<OwnFirebaseScreen />} />
        <Route path="/today-cards" element={<TodayCardsScreen />} />
      </Route>
    </>,
  ),
);

export function App() {
  useTheme();
  // The user's own activity types (e.g. Bouldering) must be known before any screen shows an activity.
  const custom = useLiveQuery(async () => (await db.settings.get('settings'))?.customActivities ?? null);
  if (custom === undefined) return null;
  registerCustomActivityTypes(custom ?? []);
  return <RouterProvider router={router} />;
}
