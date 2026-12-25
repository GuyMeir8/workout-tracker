import { afterEach, describe, expect, it } from 'vitest';
import { activitySummary, activityType, allActivityTypes, registerCustomActivityTypes, shownActivities, todayCards } from './activities';

afterEach(() => registerCustomActivityTypes([]));

describe('activity types and Today cards', () => {
  it('has walking and yoga built in', () => {
    expect(allActivityTypes().map((t) => t.name)).toEqual(['Walking', 'Yoga']);
    expect(activitySummary({ typeId: 'walk', durationSec: 3000, data: { distanceKm: 5 } }).details).toBe('50 min · 5 km · 10:00 /km');
  });

  it('no longer offers running or shows runs logged before', () => {
    expect(todayCards(['strength', 'run', 'yoga'])).toEqual(['strength', 'yoga']);
    const a = (id: string, typeId: string, deletedAt: string | null = null) => ({
      id, typeId, deletedAt, date: '2026-12-22', durationSec: 60, data: {}, createdAt: '', updatedAt: '',
    });
    const list = [a('1', 'run'), a('2', 'yoga'), a('3', 'custom-x'), a('4', 'walk', '2026-12-22')];
    expect(shownActivities(list).map((x) => x.id)).toEqual(['2', '3']);
  });

  it("knows the user's own types once registered", () => {
    expect(activityType('custom-1').name).toBe('Activity');
    registerCustomActivityTypes([
      { id: 'custom-1', name: 'Bouldering', icon: 'climb', distance: false },
      { id: 'custom-2', name: 'Cycling', icon: 'bike', distance: true },
    ]);
    expect(activityType('custom-1')).toMatchObject({ name: 'Bouldering', icon: 'climb', fields: [] });
    expect(activitySummary({ typeId: 'custom-2', durationSec: 1800, data: { distanceKm: 12 } }).details).toBe('30 min · 12 km · 2:30 /km');
  });

  it('defaults to resistance training + yoga and drops unknown cards', () => {
    expect(todayCards(undefined)).toEqual(['strength', 'yoga']);
    expect(todayCards(['walk', 'custom-x', 'strength', 'walk'])).toEqual(['walk', 'strength']);
    registerCustomActivityTypes([{ id: 'custom-x', name: 'Bouldering', icon: 'climb', distance: false }]);
    expect(todayCards(['walk', 'custom-x'])).toEqual(['walk', 'custom-x']);
  });
});
