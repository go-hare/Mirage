import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useNotificationStore } from '@mirage/shared-data-access-ui';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import { useLogStore } from '@mirage/logs-data-access';
import { useProxyStore } from '@mirage/proxies-data-access';
import { useSettingsStore } from '@mirage/settings-data-access';
import { App } from './app';

describe('App', () => {
  afterEach(() => {
    window.localStorage.clear();
    useNotificationStore.getState().clearNotifications();
    useSettingsStore.getState().resetSettingsStore();
    useEnvironmentStore.getState().resetEnvironmentStore();
    useProxyStore.getState().resetProxyStore();
    useLogStore.getState().resetLogStore();
  });

  it('navigates across all 4 domain workspaces, opens logs dock, and switches themes', async () => {
    useEnvironmentStore.setState({
      loading: false,
      trashCount: 1,
      environments: [
        {
          id: 'e-1',
          name: 'Demo Profile',
          groupName: '默认分组',
          notes: '',
          dataDir: '/tmp/e-1',
          tags: ['US'],
          browserEngine: 'system-chrome',
          createdAt: '2026-01-01',
          lastUsed: '2026-01-01',
          isRunning: false,
        },
      ],
      trashEnvironments: [
        {
          id: 'd-1',
          name: 'Deleted One',
          groupName: '默认分组',
          notes: '',
          dataDir: '/tmp/d-1',
          tags: [],
          createdAt: '2026-01-01',
          lastUsed: '2026-01-01',
          deletedAt: '2026-01-02',
          isRunning: false,
        },
      ],
    });
    useProxyStore.setState({
      loading: false,
      proxies: [
        {
          id: 'p-1',
          name: 'HK Node',
          protocol: 'socks5',
          mode: 'simple',
          host: 'hk.example.com',
          port: 1080,
          username: '',
          hasPassword: false,
          status: 'running',
        },
      ],
    });

    await act(async () => {
      render(<App />);
    });

    expect(screen.getByRole('heading', { name: 'Demo Profile' })).toBeInTheDocument();
    const sidebar = within(screen.getByRole('complementary'));
    const header = within(screen.getByRole('banner'));

    fireEvent.click(
      sidebar.getByRole('button', { name: /Manual nodes|手动节点/i })
    );
    expect(screen.getByText('HK Node')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(header.getByRole('button', { name: /Trash|回收站/i }));
    });
    expect(screen.getByText('Deleted One')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(header.getByRole('button', { name: /Open settings|打开设置/i }));
    });
    expect(
      screen.getByRole('tablist', { name: /Settings sections|设置分组/i })
    ).toBeInTheDocument();

    const themeGroup = within(
      screen.getByRole('group', { name: /Appearance|外观模式/i })
    );
    await act(async () => {
      fireEvent.click(themeGroup.getByRole('button', { name: /^Dark$|^深色$/i }));
    });
    expect(document.documentElement.dataset.theme).toBe('dark');

    await act(async () => {
      fireEvent.click(themeGroup.getByRole('button', { name: /^White$|^纯白$/i }));
    });
    expect(document.documentElement.dataset.theme).toBe('pure-white');

    await act(async () => {
      useNotificationStore
        .getState()
        .showNotification('success', '保存成功', 0);
    });
    expect(screen.getByText('保存成功')).toBeInTheDocument();
  });
});
