import { useMemo, useState } from 'react';
import {
  Activity,
  FileCode2,
  Network,
  Plus,
  ScrollText,
  Trash2,
} from 'lucide-react';
import type {
  ChromeEnvironment,
  ManagedProxy,
  ProxyConfigView,
} from '@mirage/shared-util-domain';
import { proxyApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useProxyStore } from '@mirage/proxies-data-access';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ProfileAvatar,
  ProtocolBadge,
  cn,
} from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';
import { ProxyConfigDrawer } from './proxy-config-drawer';

export interface ManualNodesViewProps {
  readonly proxies: readonly ManagedProxy[];
  readonly environments: readonly ChromeEnvironment[];
  readonly onSelectProfile: (profileId: string) => void;
  readonly onAddProxy: () => void;
  readonly onInspectLogs: (proxyId: string) => void;
}

export function ManualNodesView({
  proxies,
  environments,
  onSelectProfile,
  onAddProxy,
  onInspectLogs,
}: ManualNodesViewProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const checkExit = useProxyStore((s) => s.checkExit);
  const deleteProxy = useProxyStore((s) => s.deleteProxy);
  const refreshingExitIds = useProxyStore((s) => s.refreshingExitIds);

  const [deleteTarget, setDeleteTarget] = useState<ManagedProxy | null>(null);
  const [configProxyId, setConfigProxyId] = useState<string | null>(null);
  const [configView, setConfigView] = useState<ProxyConfigView | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState('');

  const manualNodes = useMemo(
    () => proxies.filter((p) => !p.subscriptionId && !p.isBuiltin),
    [proxies]
  );

  const protocolEntries = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const node of manualNodes) {
      const proto = String(node.protocol || 'proxy').toLowerCase();
      counts[proto] = (counts[proto] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [manualNodes]);

  const boundProfilesByProxy = useMemo(() => {
    const map = new Map<string, ChromeEnvironment[]>();
    for (const env of environments) {
      if (!env.proxyId) continue;
      const list = map.get(env.proxyId) || [];
      list.push(env);
      map.set(env.proxyId, list);
    }
    return map;
  }, [environments]);

  const handleOpenConfig = async (proxyId: string, reveal = false) => {
    setConfigProxyId(proxyId);
    setConfigLoading(true);
    setConfigError('');
    try {
      const view = await proxyApi.getConfig(proxyId, reveal);
      setConfigView(view);
    } catch (error) {
      setConfigError(formatDesktopError(error, locale));
    } finally {
      setConfigLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-line px-6 py-5">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm">
              <Network className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[20px] font-semibold tracking-tight text-ink">
                {t('手动节点', 'Manual nodes')}
              </h2>
              <p className="mt-0.5 text-ui-xs text-ink-muted">
                {t(
                  '本机加密保存的独立代理节点',
                  'Standalone proxies encrypted on this device'
                )}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {protocolEntries.map(([protocol, count]) => (
                  <span
                    key={protocol}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-[11px]"
                  >
                    <ProtocolBadge protocol={protocol} className="px-1.5 py-0" />
                    <span className="font-medium text-ink-secondary tabular-nums">
                      {count}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <Button
            type="button"
            onPress={onAddProxy}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#2563EB] px-4 text-ui font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" />
            <span>{t('添加节点', 'Add node')}</span>
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4">
        <div className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden">
          {manualNodes.length === 0 ? (
            <EmptyState
              icon={<Network className="h-5 w-5" />}
              title={t('还没有手动节点', 'No manual nodes')}
              description={t(
                '添加订阅链接或手动填写单个 SOCKS5、HTTP 节点。',
                'Add a subscription URL or enter a standalone SOCKS5 or HTTP node.'
              )}
            />
          ) : (
            <div className="ui-scrollbar min-h-0 flex-1 overflow-auto rounded-card border border-line bg-surface">
              <div className="sticky top-0 z-10 grid grid-cols-[minmax(180px,1.4fr)_86px_minmax(150px,1fr)_minmax(130px,1fr)_minmax(150px,1.2fr)_128px] items-center gap-2 border-b border-line bg-surface-muted/95 px-4 py-2 text-[11px] font-semibold text-ink-subtle backdrop-blur-sm">
                <div>{t('节点名称', 'Name')}</div>
                <div>{t('协议', 'Protocol')}</div>
                <div>{t('服务器', 'Endpoint')}</div>
                <div>{t('出口状态', 'Exit status')}</div>
                <div>{t('绑定环境', 'Bound profiles')}</div>
                <div className="pr-1 text-right">{t('操作', 'Actions')}</div>
              </div>

              {manualNodes.map((node) => {
                const bound = boundProfilesByProxy.get(node.id) || [];
                const checking = refreshingExitIds.includes(node.id);
                return (
                  <div
                    key={node.id}
                    className="grid grid-cols-[minmax(180px,1.4fr)_86px_minmax(150px,1fr)_minmax(130px,1fr)_minmax(150px,1.2fr)_128px] items-center gap-2 border-b border-line-subtle px-4 py-2.5 text-ui-xs last:border-b-0 hover:bg-surface-muted/50"
                  >
                    <div className="truncate font-medium text-ink">
                      {node.name}
                    </div>

                    <div>
                      <ProtocolBadge protocol={node.protocol} />
                    </div>

                    <div className="truncate font-mono text-[11px] text-ink-secondary">
                      {node.host}:{node.port}
                    </div>

                    <div className="min-w-0">
                      {checking ? (
                        <span className="text-ink-muted">
                          {t('检测中', 'Checking')}
                        </span>
                      ) : node.exitInfo?.ip ? (
                        <span className="truncate font-mono text-[11px] text-ink">
                          {[
                            node.exitInfo.countryCode,
                            node.exitInfo.latencyMs
                              ? `${node.exitInfo.latencyMs}ms`
                              : node.exitInfo.ip,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : (
                        <span className="text-ink-muted">
                          {node.status === 'running'
                            ? t('运行中', 'Running')
                            : t('未检测', 'Unchecked')}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {bound.length > 0 ? (
                        bound.map((env) => (
                          <button
                            key={env.id}
                            type="button"
                            onClick={() => onSelectProfile(env.id)}
                            className="inline-flex max-w-[140px] cursor-pointer items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:bg-brand-violet-soft/70"
                          >
                            <ProfileAvatar
                              id={env.id}
                              name={env.name}
                              size="sm"
                              className="h-3.5 w-3.5 rounded-[4px] text-[8px]"
                            />
                            <span className="truncate">{env.name}</span>
                          </button>
                        ))
                      ) : (
                        <span className="text-ink-subtle">—</span>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        disabled={checking}
                        title={t('检测出口', 'Check exit')}
                        onClick={() => {
                          void checkExit(node.id).catch((error) =>
                            showNotification(
                              'error',
                              formatDesktopError(error, locale)
                            )
                          );
                        }}
                        className="cursor-pointer rounded-chip p-1.5 text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-40"
                      >
                        <Activity
                          className={cn(
                            'h-3.5 w-3.5',
                            checking && 'animate-spin'
                          )}
                        />
                      </button>
                      <button
                        type="button"
                        title={t('查看配置', 'View config')}
                        onClick={() => {
                          void handleOpenConfig(node.id, false);
                        }}
                        className="cursor-pointer rounded-chip p-1.5 text-ink-secondary hover:bg-surface-muted hover:text-ink"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t('查看日志', 'View logs')}
                        onClick={() => onInspectLogs(node.id)}
                        className="cursor-pointer rounded-chip p-1.5 text-ink-secondary hover:bg-surface-muted hover:text-ink"
                      >
                        <ScrollText className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t('删除节点', 'Delete node')}
                        onClick={() => setDeleteTarget(node)}
                        className="cursor-pointer rounded-chip p-1.5 text-ink-secondary hover:bg-danger-bg hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title={t('删除节点', 'Delete node')}
        description={
          deleteTarget
            ? t(
                `确定删除「${deleteTarget.name}」吗？若有环境绑定此节点，请先解绑。`,
                `Delete "${deleteTarget.name}"? Unbind any profiles using this node first.`
              )
            : ''
        }
        confirmLabel={t('删除', 'Delete')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={() => {
          if (!deleteTarget) return;
          void deleteProxy(deleteTarget.id)
            .then(() => {
              setDeleteTarget(null);
              showNotification('info', t('节点已删除', 'Node deleted'));
            })
            .catch(() => setDeleteTarget(null));
        }}
      />

      <ProxyConfigDrawer
        open={Boolean(configProxyId)}
        loading={configLoading}
        error={configError}
        configView={configView}
        onToggleReveal={() => {
          if (configProxyId && configView) {
            void handleOpenConfig(configProxyId, configView.redacted);
          }
        }}
        onCopy={() => {
          if (configView?.json) {
            void navigator.clipboard.writeText(configView.json);
            showNotification('success', t('已复制配置', 'Config copied'));
          }
        }}
        onClose={() => {
          setConfigProxyId(null);
          setConfigView(null);
          setConfigError('');
        }}
      />
    </div>
  );
}
