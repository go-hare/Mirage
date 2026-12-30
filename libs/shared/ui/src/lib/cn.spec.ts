import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('merges conflicting custom radius and text utility classes', () => {
    expect(cn('rounded-card', 'rounded-modal')).toBe('rounded-modal');
    expect(cn('text-ui-xs', 'text-ui-base')).toBe('text-ui-base');
    expect(cn('px-2', undefined, false, 'py-1')).toBe('px-2 py-1');
  });
});
