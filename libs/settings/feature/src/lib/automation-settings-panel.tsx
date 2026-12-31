import { useEffect, useMemo, useState } from 'react';
import { Copy, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  buildAutomationSetup,
  type SnippetTab,
} from '@mirage/shared-util-domain';
import { automationApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useSettingsStore } from '@mirage/settings-data-access';
import { AppSwitch, Button, StatusBadge, cn } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

const SNIPPET_TABS: readonly {
  readonly id: SnippetTab;
  readonly label: string;
}[] = [
  { id: 'mirageMcp', label: 'Mirage MCP' },
  { id: 'playwrightMcp', label: 'Playwright MCP' },
  { id: 'devtoolsMcp', label: 'DevTools MCP' },
  { id: 'cdpCode', label: 'CDP Script' },
];

export function AutomationSettingsPanel() {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const status = useSettingsStore((s) => s.automationStatus);
  const updateAutomationConfig = useSettingsStore(
    (s) => s.updateAutomationConfig
  );
  const rotateAutomationToken = useSettingsStore(
    (s) => s.rotateAutomationToken
  );
  const loadAutomationStatus = useSettingsStore((s) => s.loadAutomationStatus);

  const [portInput, setPortInput] = useState(String(status?.port ?? 18922));
  const [token, setToken] = useState<string>('');
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('mirageMcp');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status?.port) {
      setPortInput(String(status.port));
    }
  }, [status?.port]);

  useEffect(() => {
    if (!automationApi.isAvailable()) return;
    void automationApi.getToken().then((value) => {
      if (value) setToken(value);
    });
  }, [status?.running]);

  const maskedToken = token
    ? `${token.slice(0, 8)}••••••••••••`
    : '<ACCESS_TOKEN>';

  const previewSnippet = useMemo(
    () =>
      buildAutomationSetup({
        port: status?.port ?? 18922,
        tokenSegment: maskedToken,
        tab: snippetTab,
        locale,
      }),
    [status?.port, maskedToken, snippetTab, locale]
  );

  const copySnippet = useMemo(
    () =>
      buildAutomationSetup({
        port: status?.port ?? 18922,
        tokenSegment: token || '<ACCESS_TOKEN>',
        tab: snippetTab,
        locale,
      }),
    [status?.port, token, snippetTab, locale]
  );

  const handleToggleEnabled = async (enabled: boolean) => {
    setBusy(true);
    try {
      const next = await updateAutomationConfig({
        enabled,
        localApiEnabled: enabled,
        mcpEnabled: enabled,
      });
      if (next.lastError) {
        showNotification('error', formatDesktopError(next.lastError, locale));
        return;
      }
      showNotification(
        'success',
        enabled
          ? t('本地自动化服务已启动', 'Automation service started')
          : t('本地自动化服务已关闭', 'Automation service stopped')
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPort = async () => {
    const port = Number(portInput);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      showNotification(
        'warning',
        t(
          '请输入 1024 到 65535 之间的有效端口号',
          'Enter a valid port between 1024 and 65535'
        )
      );
      return;
    }
    setBusy(true);
    try {
      const next = await updateAutomationConfig({ port });
      if (next.lastError) {
        showNotification('error', formatDesktopError(next.lastError, locale));
        return;
      }
      showNotification(
        'success',
        t(`监听端口已更新为 ${next.port}`, `Port updated to ${next.port}`)
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  const handlePickAvailablePort = async () => {
    setBusy(true);
    try {
      const next = await automationApi.pickAvailablePort();
      await loadAutomationStatus();
      if (next.lastError) {
        showNotification('error', formatDesktopError(next.lastError, locale));
        return;
      }
      showNotification(
        'success',
        t(`已切换至可用端口 ${next.port}`, `Switched to port ${next.port}`)
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    try {
      const result = await automationApi.testConnection();
      if (result === 'ready') {
        showNotification(
          'success',
          t('本地 MCP 与 CDP 控制面连接正常', 'Local MCP and CDP server is ready')
        );
      } else if (result === 'listener') {
        showNotification(
          'warning',
          t(
            '服务未启动或无法连接到本地监听端口，请先启用本地自动化服务',
            'Server is not running or unreachable on localhost; enable the service first'
          )
        );
      } else if (result === 'auth') {
        showNotification(
          'error',
          t(
            '访问令牌鉴权失败，请尝试重置令牌',
            'Access token authentication failed; try rotating the token'
          )
        );
      } else if (result === 'tools') {
        showNotification(
          'warning',
          t(
            '服务已响应，但 MCP 工具列表尚未就绪',
            'Server responded, but MCP tools are not ready yet'
          )
        );
      } else {
        showNotification(
          'error',
          t(`连接检查失败：${result}`, `Connection check failed: ${result}`)
        );
      }
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleRotate = async () => {
    setBusy(true);
    try {
      const next = await rotateAutomationToken();
      if (next) setToken(next);
      showNotification('success', t('访问令牌已重置', 'Access token rotated'));
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-ui-base font-semibold text-ink">
              {t('本地 CDP 与 MCP 控制面', 'Local CDP and MCP server')}
            </h3>
            <p className="text-ui-xs text-ink-muted">
              {t(
                '默认关闭，仅监听本机回环地址 127.0.0.1，需访问令牌鉴权。',
                'Off by default. Binds only to 127.0.0.1 with token authentication.'
              )}
            </p>
          </div>
          <StatusBadge
            label={
              status?.running
                ? t(`运行中 :${status.port}`, `Running :${status.port}`)
                : t('已停止', 'Stopped')
            }
            tone={status?.running ? 'online' : 'neutral'}
            pulse={Boolean(status?.running)}
          />
        </div>

        <AppSwitch
          label={t('启用本地自动化服务', 'Enable local CDP and MCP')}
          description={t(
            '开放 Guarded CDP、REST 与 MCP 供 AI Agent 安全调度已登录环境。',
            'Expose Guarded CDP, REST, and MCP for local AI agents.'
          )}
          isSelected={Boolean(status?.enabled)}
          isDisabled={busy}
          onChange={(checked) => {
            void handleToggleEnabled(checked);
          }}
        />

        <AppSwitch
          label={t('输入拟人化整形', 'Humanize CDP input')}
          description={t(
            '将自动化点击、滚动与键入整形为自然贝塞尔轨迹与击键节拍。',
            'Shape clicks, scrolls, and typing into natural trajectories and cadence.'
          )}
          isSelected={status?.humanizeInput !== false}
          isDisabled={busy}
          onChange={(checked) => {
            void updateAutomationConfig({ humanizeInput: checked }).catch(
              (error) => {
                showNotification('error', formatDesktopError(error, locale));
              }
            );
          }}
        />

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-ui-xs text-ink-secondary">
            {t('监听端口', 'Port')}
          </label>
          <input
            type="number"
            min={1024}
            max={65535}
            value={portInput}
            onChange={(event) => setPortInput(event.target.value)}
            className="ui-input h-8 w-28 !rounded-[9px] px-2.5 text-ui-xs tabular-nums"
          />
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={() => {
              void handleApplyPort();
            }}
            className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs font-medium"
          >
            {t('应用端口', 'Apply port')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={() => {
              void handleTestConnection();
            }}
            className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs font-medium"
          >
            {t('测试连接', 'Test connection')}
          </Button>
        </div>

        {status?.lastError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-chip border border-danger/25 bg-danger-bg px-3 py-2 text-ui-xs text-danger">
            <span>{status.lastError}</span>
            {automationApi.canPickAvailablePort() ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void handlePickAvailablePort();
                }}
                className="cursor-pointer font-semibold underline disabled:opacity-50"
              >
                {t('自动挑选可用端口', 'Pick available port')}
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-ui-base font-semibold text-ink">
            {t('访问令牌', 'Access token')}
          </h3>
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={() => {
              void handleRotate();
            }}
            className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{t('重置令牌', 'Reset token')}</span>
          </Button>
        </div>
        <div className="flex items-center gap-2 rounded-chip border border-line bg-surface px-3 py-2 text-ui-xs text-ink-secondary">
          <ShieldAlert className="h-4 w-4 shrink-0 text-status-warn" />
          <span className="truncate font-mono">
            {token
              ? maskedToken
              : t('启用服务后自动生成', 'Generated when enabled')}
          </span>
        </div>
      </section>

      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-control bg-surface-muted p-0.5">
            {SNIPPET_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSnippetTab(tab.id)}
                className={cn(
                  'h-7 cursor-pointer rounded-chip px-2.5 text-ui-xs font-medium transition-colors',
                  snippetTab === tab.id
                    ? 'bg-surface text-ink shadow-card'
                    : 'text-ink-secondary hover:text-ink'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="ghost"
            onPress={() => {
              if (navigator.clipboard) {
                void navigator.clipboard.writeText(copySnippet);
                showNotification(
                  'success',
                  t('完整接入配置已复制', 'Setup copied')
                );
              }
            }}
            className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs font-medium"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{t('复制配置', 'Copy setup')}</span>
          </Button>
        </div>

        <pre className="ui-scrollbar max-h-64 overflow-auto rounded-card border border-line bg-surface p-3 font-mono text-[11.5px] leading-relaxed text-ink">
          {previewSnippet}
        </pre>
      </section>
    </div>
  );
}
