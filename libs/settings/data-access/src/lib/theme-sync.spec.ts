import { afterEach, describe, expect, it } from 'vitest';
import {
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  normalizeThemePreference,
  resolveThemePreference,
} from './theme-sync';

describe('theme-sync', () => {
  afterEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themePreference;
  });

  it('normalizes unknown values to Pastel Silk light mode', () => {
    expect(normalizeThemePreference('unknown')).toBe('light');
    expect(normalizeThemePreference('pure-white')).toBe('pure-white');
    expect(resolveThemePreference('system', true)).toBe('dark');
    expect(resolveThemePreference('system', false)).toBe('light');
  });

  it('syncs document dataset and localStorage', () => {
    const cleanup = applyThemeToDocument('pure-white');
    expect(document.documentElement.dataset.theme).toBe('pure-white');
    expect(document.documentElement.dataset.themePreference).toBe('pure-white');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('pure-white');
    cleanup();
  });
});
