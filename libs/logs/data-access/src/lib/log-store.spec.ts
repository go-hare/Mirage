import { afterEach, describe, expect, it } from 'vitest';
import { useLogStore } from './log-store';

describe('useLogStore', () => {
  afterEach(() => {
    window.localStorage.clear();
    useLogStore.getState().resetLogStore();
  });

  it('opens the dock and switches to traffic error view on jumpToError', () => {
    useLogStore.getState().jumpToError('environments');
    const state = useLogStore.getState();
    expect(state.dockPreferences.environments.open).toBe(true);
    expect(state.activeTab).toBe('traffic');
    expect(state.level).toBe('error');
    expect(state.jumpToErrorTick).toBe(1);
  });

  it('persists display mode changes', () => {
    useLogStore.getState().setDisplayMode('modal');
    expect(useLogStore.getState().displayMode).toBe('modal');
    expect(window.localStorage.getItem('mirage.log-display-mode.v1')).toBe(
      'modal'
    );
  });
});
