import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CountBadge, StatusBadge, TagBadge } from './app-badge';

describe('app-badge', () => {
  it('renders StatusBadge label and hides zero CountBadge', () => {
    const { container } = render(
      <div>
        <StatusBadge label="运行中" tone="online" />
        <CountBadge count={0} />
        <CountBadge count={120} tone="danger" />
        <TagBadge label="US" />
      </div>
    );
    expect(screen.getByText('运行中')).toBeTruthy();
    expect(screen.getByText('99+')).toBeTruthy();
    expect(screen.getByText('US')).toBeTruthy();
    expect(container.textContent).not.toContain('0');
  });
});
