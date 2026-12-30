import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { automationApi, systemApi } from '@mirage/shared-util-desktop';
import { useNotificationStore } from '@mirage/shared-data-access-ui';
import { useSettingsStore } from '@mirage/settings-data-access';
import { SettingsPage } from './settings-page';

describe('SettingsPage', () => {
  afterEach(() => {
    window.localStorage.clear();
    useSettingsStore.getState().resetSettingsStore();
  });

  it('switches between settings tabs and updates Pastel Silk theme mode', () => {
    const onTabChange = vi.fn();
    const { rerender } = render(
      <SettingsPage
        activeTab="general"
        onTabChange={onTabChange}
        onDataRestored={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Dark|深色主题/i }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(screen.getByRole('tab', { name: /Components|组件/i }));
    expect(onTabChange).toHaveBeenCalledWith('components');

    rerender(
      <SettingsPage
        activeTab="components"
        onTabChange={onTabChange}
        onDataRestored={vi.fn()}
      />
    );
    expect(
      screen.queryByText(/官方 Google Chrome|Official Google Chrome/i)
    ).not.toBeInTheDocument();
    expect(screen.getByText('fingerprint-chromium')).toBeInTheDocument();
    expect(screen.getByText('Camoufox (Firefox)')).toBeInTheDocument();
    expect(screen.queryByText('sing-box')).not.toBeInTheDocument();

    rerender(
      <SettingsPage
        activeTab="automation"
        onTabChange={onTabChange}
        onDataRestored={vi.fn()}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Playwright MCP' })
    ).toBeInTheDocument();
  });

  it('hides terminal done kernel progress banner and shows active downloading banner', () => {
    const onTabChange = vi.fn();
    useSettingsStore.setState({
      kernelProgress: {
        target: 'camoufox',
        version: '159.0-beta.48',
        stage: 'done',
        percent: 100,
      },
    });
    const { rerender } = render(
      <SettingsPage
        activeTab="components"
        onTabChange={onTabChange}
        onDataRestored={vi.fn()}
      />
    );
    expect(screen.queryByText(/159\.0-beta\.48/)).not.toBeInTheDocument();

    useSettingsStore.setState({
      kernelProgress: {
        target: 'camoufox',
        version: '159.0-beta.48',
        stage: 'downloading',
        percent: 42,
      },
    });
    rerender(
      <SettingsPage
        activeTab="components"
        onTabChange={onTabChange}
        onDataRestored={vi.fn()}
      />
    );
    expect(screen.getByText(/159\.0-beta\.48.*42%/)).toBeInTheDocument();
  });

  it('maps testConnection status codes, masks preview token, copies real token, and displays lastError', async () => {
    const secretToken = 'mr_live_secret123456789';
    vi.spyOn(automationApi, 'isAvailable').mockReturnValue(true);
    vi.spyOn(automationApi, 'getToken').mockResolvedValue(secretToken);
    const testSpy = vi
      .spyOn(automationApi, 'testConnection')
      .mockResolvedValueOnce('listener')
      .mockResolvedValueOnce('ready');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    useSettingsStore.setState({
      automationStatus: {
        enabled: true,
        localApiEnabled: true,
        mcpEnabled: true,
        humanizeInput: true,
        port: 18922,
        baseUrl: 'http://127.0.0.1:18922',
        running: false,
        lastError: '端口 18922 已被占用',
        stdioBridgePath: '/tmp/mcpStdioBridge.js',
      },
    });

    render(
      <SettingsPage
        activeTab="automation"
        onTabChange={vi.fn()}
        onDataRestored={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('mr_live_••••••••••••')).toBeInTheDocument();
    });
    expect(screen.getByText('端口 18922 已被占用')).toBeInTheDocument();

    const pre = document.querySelector('pre');
    expect(pre?.textContent).toContain('mr_live_••••••••••••');
    expect(pre?.textContent).not.toContain(secretToken);

    fireEvent.click(screen.getByRole('button', { name: /复制配置|Copy setup/i }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain(secretToken);

    fireEvent.click(
      screen.getByRole('button', { name: /测试连接|Test connection/i })
    );
    await waitFor(() => {
      expect(testSpy).toHaveBeenCalledTimes(1);
      const notice = useNotificationStore.getState().notifications.at(-1);
      expect(notice?.type).toBe('warning');
      expect(notice?.message).not.toBe('listener');
    });

    fireEvent.click(
      screen.getByRole('button', { name: /测试连接|Test connection/i })
    );
    await waitFor(() => {
      expect(testSpy).toHaveBeenCalledTimes(2);
      const notice = useNotificationStore.getState().notifications.at(-1);
      expect(notice?.type).toBe('success');
    });

    vi.restoreAllMocks();
  });

  it('offers one-click migration from legacy Mirage folder to Mirage anchor folder', async () => {
    const legacyDir = 'C:\\Users\\demo\\AppData\\Roaming\\Mirage';
    const anchorDir = 'C:\\Users\\demo\\AppData\\Roaming\\Mirage';
    vi.spyOn(systemApi, 'getStorageInfo').mockResolvedValue({
      dataDirectory: legacyDir,
      configDirectory: legacyDir,
      anchorDirectory: anchorDir,
      isLegacyDirectory: true,
      isUnified: true,
      recommendedDirectory: null,
    });
    const inspectSpy = vi
      .spyOn(systemApi, 'inspectStorageTarget')
      .mockResolvedValue({
        targetPath: anchorDir,
        mode: 'migrate',
        exists: false,
      });
    const changeSpy = vi
      .spyOn(systemApi, 'changeConfigDir')
      .mockResolvedValue(true);

    render(
      <SettingsPage
        activeTab="general"
        onTabChange={vi.fn()}
        onDataRestored={vi.fn()}
      />
    );

    const migrateBtn = await screen.findByRole('button', {
      name: /迁移到 Mirage|Migrate to Mirage/i,
    });
    expect(screen.getByText(legacyDir)).toBeInTheDocument();
    fireEvent.click(migrateBtn);

    await waitFor(() => {
      expect(inspectSpy).toHaveBeenCalledWith(anchorDir, { allowCreate: true });
    });

    const confirmBtn = await screen.findByRole('button', {
      name: /复制并重启切换|Copy and restart/i,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(changeSpy).toHaveBeenCalledWith(anchorDir, {
        allowCreate: true,
        copyData: true,
      });
    });

    vi.restoreAllMocks();
  });
});
