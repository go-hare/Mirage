import { afterEach, describe, expect, it } from 'vitest';
import { useEnvironmentStore } from './environment-store';

describe('useEnvironmentStore', () => {
  afterEach(() => {
    window.localStorage.clear();
    useEnvironmentStore.getState().resetEnvironmentStore();
  });

  it('toggles favorites and persists them to localStorage', () => {
    const store = useEnvironmentStore.getState();
    store.toggleFavorite('env-1');
    expect(useEnvironmentStore.getState().favoriteIds).toEqual(['env-1']);
    expect(
      JSON.parse(
        window.localStorage.getItem('mirage.env.favorites') || '[]'
      )
    ).toEqual(['env-1']);

    store.toggleFavorite('env-1');
    expect(useEnvironmentStore.getState().favoriteIds).toEqual([]);
  });

  it('resets favoritesOnly when switching current group', () => {
    const store = useEnvironmentStore.getState();
    store.setFavoritesOnly(true);
    expect(useEnvironmentStore.getState().favoritesOnly).toBe(true);
    store.setCurrentGroup('电商分组');
    expect(useEnvironmentStore.getState().currentGroup).toBe('电商分组');
    expect(useEnvironmentStore.getState().favoritesOnly).toBe(false);
  });
});
