import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NodePickerPopover } from './node-picker-popover';
import { ProfileAvatar } from './profile-avatar';
import { ProtocolBadge } from './protocol-badge';

describe('Safarier-style UI primitives', () => {
  it('renders deterministic uppercase initial in ProfileAvatar', () => {
    const { container } = render(<ProfileAvatar id="abc-123" name="us store" size="lg" />);
    expect(container.textContent).toBe('U');
    expect(container.firstElementChild?.className).toContain('h-14');
  });

  it('maps protocol labels in ProtocolBadge', () => {
    render(
      <div>
        <ProtocolBadge protocol="vless" />
        <ProtocolBadge protocol="shadowsocks" />
        <ProtocolBadge protocol="socks5" />
      </div>
    );
    expect(screen.getByText('VLESS')).toBeTruthy();
    expect(screen.getByText('SS')).toBeTruthy();
    expect(screen.getByText('SOCKS5')).toBeTruthy();
  });

  it('filters and selects nodes inside NodePickerPopover', () => {
    const onChange = vi.fn();
    render(
      <NodePickerPopover
        value=""
        onChange={onChange}
        subscriptions={[{ id: 'sub-1', name: 'Demo Airport' }]}
        items={[
          {
            id: 'direct',
            name: 'Direct (Bypass TUN)',
            protocol: 'direct',
            host: '',
            port: 0,
            isBuiltin: true,
          },
          {
            id: 'node-1',
            name: 'US-West-01',
            protocol: 'vless',
            host: '203.0.113.10',
            port: 443,
            subscriptionId: 'sub-1',
          },
          {
            id: 'node-2',
            name: 'JP-Tokyo-02',
            protocol: 'socks5',
            host: '203.0.113.20',
            port: 1080,
          },
        ]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Select proxy/i }));
    const search = screen.getByPlaceholderText('Search node, host, protocol');
    fireEvent.change(search, { target: { value: 'Tokyo' } });
    expect(screen.queryByText('US-West-01')).toBeNull();
    fireEvent.click(screen.getByText('JP-Tokyo-02'));
    expect(onChange).toHaveBeenCalledWith('node-2');
  });
});
