import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AddProxyOrSubscriptionModal } from './add-proxy-or-subscription-modal';

describe('AddProxyOrSubscriptionModal manual proxy auto-recognition', () => {
  it('auto-fills protocol, host, port, username, password, and name when pasting into host', () => {
    render(<AddProxyOrSubscriptionModal open onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('tab', { name: /手动代理|Manual proxy/i }));

    const hostInput = screen.getByPlaceholderText('203.0.113.10');
    fireEvent.change(hostInput, {
      target: { value: 'socks5://alice:s3cr3t@203.0.113.10:1080#美国住宅' },
    });

    expect(hostInput).toHaveValue('203.0.113.10');
    expect(screen.getByPlaceholderText(/例如：美国住宅出口|For example: US Residential/i)).toHaveValue('美国住宅');
    expect(screen.getByDisplayValue('1080')).toBeInTheDocument();
    expect(screen.getByDisplayValue('alice')).toBeInTheDocument();
    expect(screen.getByDisplayValue('s3cr3t')).toBeInTheDocument();
    expect(screen.getByText(/已自动识别|Auto-filled/i)).toBeInTheDocument();

    fireEvent.change(hostInput, {
      target: { value: '198.51.100.7:8080:bob:p:w' },
    });

    expect(hostInput).toHaveValue('198.51.100.7');
    expect(screen.getByDisplayValue('8080')).toBeInTheDocument();
    expect(screen.getByDisplayValue('bob')).toBeInTheDocument();
    expect(screen.getByDisplayValue('p:w')).toBeInTheDocument();
  });
});
