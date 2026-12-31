import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ChromeEnvironment,
  EnvironmentHealthReport,
} from '@mirage/shared-util-domain';
import { environmentApi } from '@mirage/shared-util-desktop';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import { ProfileDetailView } from './profile-detail-view';

const SAMPLE_ENV: ChromeEnvironment = {
  id: 'env-1',
  name: 'JP Main',
  groupName: '默认分组',
  notes: '',
  dataDir: '/tmp/env-1',
  tags: [],
  browserEngine: 'fingerprint-chromium',
  createdAt: '2026-01-01',
  lastUsed: '2026-01-01',
  isRunning: false,
};

function makeReport(
  overall: 'pass' | 'warn' | 'fail'
): EnvironmentHealthReport {
  return {
    overall,
    checkedAt: '2026-12-30T00:00:00.000Z',
    summary: {
      ip: '103.151.173.99',
      countryCode: 'JP',
      timezone: 'Asia/Tokyo',
      language: 'ja-JP',
      proxyMode: 'managed',
      browserEngine: 'fingerprint-chromium',
    },
    items: [
      {
        id: 'proxy',
        label: '代理与出口 IP',
        status: overall,
        value: '103.151.173.99 (JP)',
        detail: overall === 'pass' ? '运行正常' : '检测到异常',
      },
    ],
  };
}

describe('ProfileDetailView pre-launch health check', () => {
  beforeEach(() => {
    vi.spyOn(environmentApi, 'isAvailable').mockReturnValue(true);
    vi.spyOn(environmentApi, 'getStorageStats').mockResolvedValue({
      exists: false,
      totalBytes: 0,
      cacheBytes: 0,
    });
    vi.spyOn(environmentApi, 'checkLaunchConsistency').mockResolvedValue({
      ok: true,
      hasError: false,
      canAutoAlign: false,
      issues: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    useEnvironmentStore.getState().resetEnvironmentStore();
  });

  it('launches silently without opening health dialog when all checks pass', async () => {
    const inspectSpy = vi
      .spyOn(environmentApi, 'inspectHealth')
      .mockResolvedValue(makeReport('pass'));
    const launchSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'launchEnvironment')
      .mockResolvedValue(true);

    render(
      <ProfileDetailView
        environment={SAMPLE_ENV}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: /启动浏览器|Launch browser/i })
    );

    await waitFor(() => {
      expect(inspectSpy).toHaveBeenCalledWith('env-1');
      expect(launchSpy).toHaveBeenCalledWith('env-1');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('pauses launch and shows Launch now button when health check returns warn', async () => {
    vi.spyOn(environmentApi, 'inspectHealth').mockResolvedValue(
      makeReport('warn')
    );
    const launchSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'launchEnvironment')
      .mockResolvedValue(true);

    render(
      <ProfileDetailView
        environment={SAMPLE_ENV}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: /启动浏览器|Launch browser/i })
    );

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(launchSpy).not.toHaveBeenCalled();

    const confirmButton = screen.getByRole('button', {
      name: /继续启动|Launch now/i,
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(launchSpy).toHaveBeenCalledWith('env-1');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('blocks launch and hides Launch now button when health check returns fail', async () => {
    vi.spyOn(environmentApi, 'inspectHealth').mockResolvedValue(
      makeReport('fail')
    );
    const launchSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'launchEnvironment')
      .mockResolvedValue(true);

    render(
      <ProfileDetailView
        environment={SAMPLE_ENV}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: /启动浏览器|Launch browser/i })
    );

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(launchSpy).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: /继续启动|Launch now/i })
    ).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('button', { name: /^(关闭|Close)$/i })
        .some((btn) => /^(关闭|Close)$/i.test(btn.textContent?.trim() ?? ''))
    ).toBe(true);
  });

  it('always opens health dialog on manual inspect even when all checks pass', async () => {
    const inspectSpy = vi
      .spyOn(environmentApi, 'inspectHealth')
      .mockResolvedValue(makeReport('pass'));

    const { rerender } = render(
      <ProfileDetailView
        environment={SAMPLE_ENV}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        healthRequestVersion={0}
        onInspectProxyLogs={vi.fn()}
      />
    );

    rerender(
      <ProfileDetailView
        environment={SAMPLE_ENV}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        healthRequestVersion={1}
        onInspectProxyLogs={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(inspectSpy).toHaveBeenCalledWith('env-1');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.getByText('代理与出口 IP')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /继续启动|Launch now/i })
    ).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('button', { name: /^(关闭|Close)$/i })
        .some((btn) => /^(关闭|Close)$/i.test(btn.textContent?.trim() ?? ''))
    ).toBe(true);
  });

  it('does not auto-launch when remounted with an existing launchRequestVersion', async () => {
    const inspectSpy = vi
      .spyOn(environmentApi, 'inspectHealth')
      .mockResolvedValue(makeReport('pass'));
    const launchSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'launchEnvironment')
      .mockResolvedValue(true);

    render(
      <ProfileDetailView
        environment={SAMPLE_ENV}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        launchRequestVersion={1}
        onInspectProxyLogs={vi.fn()}
      />
    );

    await Promise.resolve();
    expect(inspectSpy).not.toHaveBeenCalled();
    expect(launchSpy).not.toHaveBeenCalled();
  });

  it('hides engine selector copy and upgrades legacy system-chrome profile on launch', async () => {
    const legacyEnv: ChromeEnvironment = {
      ...SAMPLE_ENV,
      id: 'env-legacy',
      browserEngine: 'system-chrome',
    };
    const updateSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'updateEnvironment')
      .mockResolvedValue({
        ...legacyEnv,
        browserEngine: 'fingerprint-chromium',
      });
    const inspectSpy = vi
      .spyOn(environmentApi, 'inspectHealth')
      .mockResolvedValue(makeReport('pass'));
    const launchSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'launchEnvironment')
      .mockResolvedValue(true);

    render(
      <ProfileDetailView
        environment={legacyEnv}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );

    expect(
      screen.queryByText(/^(浏览器引擎|Engine)$/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Google Chrome/i)).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /启动浏览器|Launch browser/i })
    );

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('env-legacy', {
        browserEngine: 'fingerprint-chromium',
      });
      expect(inspectSpy).toHaveBeenCalledWith('env-legacy');
      expect(launchSpy).toHaveBeenCalledWith('env-legacy');
    });
  });

  it('reveals engine row only when Camoufox is installed and preserves camoufox engine on launch', async () => {
    const camoufoxEnv: ChromeEnvironment = {
      ...SAMPLE_ENV,
      id: 'env-cf',
      browserEngine: 'camoufox',
    };
    const updateSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'updateEnvironment')
      .mockResolvedValue(camoufoxEnv);
    const inspectSpy = vi
      .spyOn(environmentApi, 'inspectHealth')
      .mockResolvedValue(makeReport('pass'));
    const launchSpy = vi
      .spyOn(useEnvironmentStore.getState(), 'launchEnvironment')
      .mockResolvedValue(true);

    const { rerender } = render(
      <ProfileDetailView
        environment={SAMPLE_ENV}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        hasCamoufoxKernel={false}
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );
    expect(
      screen.queryByText(/^(浏览器内核|Engine)$/i)
    ).not.toBeInTheDocument();

    rerender(
      <ProfileDetailView
        environment={camoufoxEnv}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        hasCamoufoxKernel
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );
    expect(screen.getByText(/^(浏览器内核|Engine)$/i)).toBeInTheDocument();
    expect(screen.getByText('Camoufox (Firefox)')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /启动浏览器|Launch browser/i })
    );

    await waitFor(() => {
      expect(inspectSpy).toHaveBeenCalledWith('env-cf');
      expect(launchSpy).toHaveBeenCalledWith('env-cf');
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('shows AI controlled badge only when running with active CDP sessions', () => {
    const { rerender } = render(
      <ProfileDetailView
        environment={{ ...SAMPLE_ENV, isRunning: true, activeCdpSessions: 0 }}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );
    expect(
      screen.queryByText(/^(AI 操控中|AI controlled)$/i)
    ).not.toBeInTheDocument();

    rerender(
      <ProfileDetailView
        environment={{ ...SAMPLE_ENV, isRunning: true, activeCdpSessions: 1 }}
        managedProxies={[]}
        subscriptions={[]}
        hasFingerprintKernel
        requireHealthCheckOnLaunch
        onInspectProxyLogs={vi.fn()}
      />
    );
    expect(
      screen.getByText(/^(AI 操控中|AI controlled)$/i)
    ).toBeInTheDocument();
  });
});
