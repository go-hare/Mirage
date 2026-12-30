import { describe, expect, it } from 'vitest';
import { matchesTagFilter, normalizeEnvironmentTags } from './environmentTags';

describe('environmentTags', () => {
  it('normalizes whitespace and deduplicates case-insensitively', () => {
    expect(normalizeEnvironmentTags(['  Alpha ', 'alpha', 'Beta', ''])).toEqual([
      'Alpha',
      'Beta',
    ]);
  });

  it('matches all and any tag filter modes', () => {
    expect(matchesTagFilter(['alpha', 'beta'], ['alpha'], 'all')).toBe(true);
    expect(matchesTagFilter(['alpha'], ['alpha', 'beta'], 'all')).toBe(false);
    expect(matchesTagFilter(['alpha'], ['alpha', 'beta'], 'any')).toBe(true);
  });
});
