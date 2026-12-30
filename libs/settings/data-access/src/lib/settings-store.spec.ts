import { afterEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from './settings-store';

describe('useSettingsStore', () => {
  afterEach(() => {
    window.localStorage.clear();
    useSettingsStore.getState().resetSettingsStore();
  });

  it('switches theme modes optimistically and updates document dataset', async () => {
    await useSettingsStore.getState().setThemeMode('dark');
    expect(useSettingsStore.getState().themeMode).toBe('dark');
    expect(useSettingsStore.getState().resolvedTheme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    await useSettingsStore.getState().setThemeMode('pure-white');
    expect(document.documentElement.dataset.theme).toBe('pure-white');
  });

  it('updates locale immediately in browser preview mode', async () => {
    await useSettingsStore.getState().setLocale('zh-CN');
    expect(useSettingsStore.getState().locale).toBe('zh-CN');
  });
});
