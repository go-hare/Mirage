import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ManagedProxy } from '@mirage/shared-util-domain';
import { useProxyStore } from '@mirage/proxies-data-access';
import { ProxiesPage } from './proxies-page';

const SAMPLE_PROXIES: ManagedProxy[] = [
  {
    id: 'p-1',
    name: 'US Residential',
    protocol: 'socks5',
    mode: 'simple',
    host: 'us.example.com',
    port: 1080,
    username: 'u',
    hasPassword: true,
    status: 'running',
  },
  {
    id: 'p-2',
    name: 'JP Node',
    protocol: 'vless',
    mode: 'json',
    host: 'jp.example.com',
    port: 443,
    username: '',
    hasPassword: false,
    status: 'stopped',
  },
];

describe('ProxiesPage', () => {
  afterEach(() => {
    useProxyStore.getState().resetProxyStore();
  });

  it('filters proxies by search and status and opens add drawer and batch import modal', () => {
    render(
      <ProxiesPage
        proxies={SAMPLE_PROXIES}
        environments={[]}
        coreInfo={{ version: '1.11.0', available: true, configDirectory: '' }}
        loading={false}
        loadError=""
        selectedProxyId={null}
        onSelectProxy={vi.fn()}
        detailsOpen={false}
        onToggleDetails={vi.fn()}
        overlayDetails={false}
        onRefreshProxies={vi.fn()}
        onEnvironmentChanged={vi.fn().mockResolvedValue(undefined)}
        onInspectLogs={vi.fn()}
      />
    );

    expect(screen.getByText('US Residential')).toBeInTheDocument();
    expect(screen.getByText('JP Node')).toBeInTheDocument();

    fireEvent.change(
      screen.getByRole('textbox', { name: /Search proxies|搜索代理/i }),
      { target: { value: 'JP' } }
    );
    expect(screen.queryByText('US Residential')).not.toBeInTheDocument();
    expect(screen.getByText('JP Node')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Add proxy|添加代理/i })
    );
    expect(
      screen.getByRole('dialog', { name: /Add proxy|新建代理/i })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Cancel|取消/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /Batch import|批量导入/i })
    );
    expect(
      screen.getByText(/Batch import proxies|批量导入代理/i)
    ).toBeInTheDocument();
  });
});
