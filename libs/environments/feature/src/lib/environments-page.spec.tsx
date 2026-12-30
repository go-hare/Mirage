import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChromeEnvironment } from '@mirage/shared-util-domain';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import { EnvironmentsPage } from './environments-page';

const SAMPLE_ENVS: ChromeEnvironment[] = [
  {
    id: 'e-1',
    name: 'US Store',
    groupName: '电商',
    notes: 'Main shop',
    dataDir: '/tmp/e-1',
    tags: ['US'],
    browserEngine: 'fingerprint-chromium',
    createdAt: '2026-01-01',
    lastUsed: '2026-01-01',
    isRunning: false,
  },
  {
    id: 'e-2',
    name: 'JP Store',
    groupName: '电商',
    notes: '',
    dataDir: '/tmp/e-2',
    tags: ['JP'],
    browserEngine: 'system-chrome',
    createdAt: '2026-01-01',
    lastUsed: '2026-01-01',
    isRunning: true,
  },
];

describe('EnvironmentsPage', () => {
  afterEach(() => {
    window.localStorage.clear();
    useEnvironmentStore.getState().resetEnvironmentStore();
  });

  it('filters profiles and opens create modal', () => {
    render(
      <EnvironmentsPage
        environments={SAMPLE_ENVS}
        allGroups={['电商']}
        currentGroup="用户分组"
        favoritesOnly={false}
        managedProxies={[]}
        loading={false}
        hasFingerprintKernel
        requireHealthCheckOnLaunch={false}
        overlayDetails={false}
        onInspectProxyLogs={vi.fn()}
        onNavigateComponents={vi.fn()}
        onNavigateProxies={vi.fn()}
      />
    );

    expect(screen.getByText('US Store')).toBeInTheDocument();
    expect(screen.getByText('JP Store')).toBeInTheDocument();

    fireEvent.change(
      screen.getByRole('textbox', { name: /Search profiles|搜索环境/i }),
      { target: { value: 'US' } }
    );
    expect(screen.getByText('US Store')).toBeInTheDocument();
    expect(screen.queryByText('JP Store')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /New profile|新建环境/i })
    );
    expect(
      screen.getByRole('dialog')
    ).toBeInTheDocument();
  });
});
