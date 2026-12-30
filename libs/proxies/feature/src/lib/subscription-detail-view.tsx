import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Edit3,
  FileCode2,
  Radio,
  RefreshCw,
  ScrollText,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  ChromeEnvironment,
  ManagedProxy,
  ProxyConfigView,
  ProxySubscription,
} from '@mirage/shared-util-domain';
import { proxyApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useProxyStore } from '@mirage/proxies-data-access';
import {
  AppModal,
  Button,
  ConfirmDialog,
  EmptyState,
  ProfileAvatar,
  ProtocolBadge,
  cn,
} from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';
import { ProxyConfigDrawer } from './proxy-config-drawer';

export interface SubscriptionDetailViewProps {
  readonly subscription: ProxySubscription;
  readonly proxies: readonly ManagedProxy[];
  readonly environments: readonly ChromeEnvironment[];
  readonly onSelectProfile: (profileId: string) => void;
  readonly onInspectLogs: (proxyId: string) => void;
  readonly onDeleted?: () => void;
}

export function SubscriptionDetailView({
  subscription,
  proxies,
  environments,
  onSelectProfile,
  onInspectLogs,
  onDeleted,
}: SubscriptionDetailViewProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const refreshSubscription = useProxyStore((s) => s.refreshSubscription);
  const updateSubscription = useProxyStore((s) => s.updateSubscription);
  const removeSubscription = useProxyStore((s) => s.removeSubscription);
  const checkExit = useProxyStore((s) => s.checkExit);
  const refreshingSubscriptionIds = useProxyStore(
    (s) => s.refreshingSubscriptionIds
  );
  const refreshingExitIds = useProxyStore((s) => s.refreshingExitIds);

  const [query, setQuery] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState(subscription.name);
  const [editSource, setEditSource] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [configProxyId, setConfigProxyId] = useState<string | null>(null);
  const [configView, setConfigView] = useState<ProxyConfigView | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState('');

  const isRefreshing = refreshingSubscriptionIds.includes(subscription.id);

  const nodes = useMemo(
    () => proxies.filter((proxy) => proxy.subscriptionId === subscription.id),
    [proxies, subscription.id]
  );

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(
      (node) =>
        node.name.toLowerCase().includes(q) ||
        node.protocol.toLowerCase().includes(q) ||
        `${node.host}:${node.port}`.toLowerCase().includes(q)
    );
  }, [nodes, query]);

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

  const protocolEntries = useMemo(
    () =>
      Object.entries(subscription.protocolCounts || {}).sort(
        (a, b) => b[1] - a[1]
      ),
    [subscription.protocolCounts]
  );

  const handleRefresh = async () => {
    try {
      const result = await refreshSubscription(subscription.id, {
        useGlobalProxy: true,
      });
      const sync = result.syncResult;
      if (sync) {
        showNotification(
          'success',
          t(
            `已同步 ${sync.totalNodes} 个节点（新增 ${sync.addedCount}，更新 ${sync.updatedCount}，跳过运行中 ${sync.skippedRunningCount}）`,
            `Synced ${sync.totalNodes} nodes (${sync.addedCount} added, ${sync.updatedCount} updated, ${sync.skippedRunningCount} running skipped)`
          )
        );
      }
    } catch {
      // Error toast already emitted by store
    }
  };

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

  const handleSaveEdit = async () => {
    if (!editName.trim()) return;
    setEditBusy(true);
    try {
      await updateSubscription(subscription.id, {
        name: editName.trim(),
        ...(editSource.trim() ? { input: editSource.trim() } : {}),
      });
      setEditOpen(false);
      setEditSource('');
      showNotification('success', t('订阅已更新', 'Subscription updated'));
    } catch {
      // Error toast handled by store
    } finally {
      setEditBusy(false);
    }
  };

  const updatedText = subscription.updatedAt
    ? new Date(subscription.updatedAt).toLocaleString(
        locale === 'zh-CN' ? 'zh-CN' : 'en-US'
      )
    : t('尚未更新', 'Never updated');

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-line px-6 py-5">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
              <Radio className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[20px] font-semibold tracking-tight text-ink">
                {subscription.name}
              </h2>
              <p className="mt-0.5 truncate font-mono text-ui-xs text-ink-muted">
                {subscription.kind === 'inline'
                  ? t('本机保存的直贴节点组', 'Locally saved inline node group')
                  : subscription.redactedUrl}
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
                <span className="ml-1 text-[11px] text-ink-muted">
                  {t(`更新于 ${updatedText}`, `Updated ${updatedText}`)}
                </span>
                {subscription.skippedCount > 0 ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    {t(
                      `跳过 ${subscription.skippedCount} 条不支持行`,
                      `${subscription.skippedCount} skipped`
                    )}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-2">
            <Button
              type="button"
              isDisabled={isRefreshing}
              onPress={() => {
                void handleRefresh();
              }}
              className="inline-flex h-9 min-w-[126px] cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#2563EB] px-4 text-ui font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              <RefreshCw
                className={cn('h-4 w-4', isRefreshing && 'animate-spin')}
              />
              <span>
                {isRefreshing
                  ? t('同步中', 'Syncing')
                  : t('刷新订阅', 'Refresh')}
              </span>
            </Button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditName(subscription.name);
                  setEditSource('');
                  setEditOpen(true);
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-chip px-2 py-1 text-ui-xs text-ink-secondary hover:bg-surface-muted hover:text-ink"
              >
                <Edit3 className="h-3 w-3" />
                <span>{t('编辑', 'Edit')}</span>
              </button>
              <button
                type="button"
                onClick={() => setDeleteOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-chip px-2 py-1 text-ui-xs text-danger hover:bg-danger-bg"
              >
                <Trash2 className="h-3 w-3" />
                <span>{t('删除', 'Delete')}</span>
              </button>
            </div>
          </div>
        </div>

        {subscription.lastError ? (
          <div className="mx-auto mt-3 flex w-full max-w-5xl items-center gap-2 rounded-item border border-danger/25 bg-danger-bg px-3 py-2 text-ui-xs text-danger">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{subscription.lastError}</span>
          </div>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4">
        <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-3 overflow-hidden">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <div className="relative w-full max-w-[300px]">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('搜索节点名称、地址或协议', 'Search nodes')}
                className="ui-input h-8 w-full pr-3 pl-8 text-ui-xs"
              />
            </div>
            <span className="text-ui-xs text-ink-muted tabular-nums">
              {t(
                `${filteredNodes.length} 个节点`,
                `${filteredNodes.length} nodes`
              )}
            </span>
          </div>

          {filteredNodes.length === 0 ? (
            <EmptyState
              icon={<Radio className="h-5 w-5" />}
              title={t('暂无匹配节点', 'No matching nodes')}
              description={t(
                '可以尝试清空搜索词，或点击右上角刷新订阅。',
                'Clear your search query or refresh the subscription.'
              )}
            />
          ) : (
            <div className="ui-scrollbar min-h-0 flex-1 overflow-auto rounded-card border border-line bg-surface">
              <div className="sticky top-0 z-10 grid grid-cols-[minmax(180px,1.4fr)_86px_minmax(150px,1fr)_minmax(140px,1fr)_minmax(150px,1.2fr)_104px] items-center gap-2 border-b border-line bg-surface-muted/95 px-4 py-2 text-[11px] font-semibold text-ink-subtle backdrop-blur-sm">
                <div>{t('节点名称', 'Name')}</div>
                <div>{t('协议', 'Protocol')}</div>
                <div>{t('服务器', 'Endpoint')}</div>
                <div>{t('出口状态', 'Exit status')}</div>
                <div>{t('绑定环境', 'Bound profiles')}</div>
                <div className="pr-1 text-right">{t('操作', 'Actions')}</div>
              </div>

              {filteredNodes.map((node) => {
                const bound = boundProfilesByProxy.get(node.id) || [];
                const checking = refreshingExitIds.includes(node.id);
                return (
                  <div
                    key={node.id}
                    className="grid grid-cols-[minmax(180px,1.4fr)_86px_minmax(150px,1fr)_minmax(140px,1fr)_minmax(150px,1.2fr)_104px] items-center gap-2 border-b border-line-subtle px-4 py-2.5 text-ui-xs last:border-b-0 hover:bg-surface-muted/50"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-ink">
                        {node.name}
                      </span>
                      {node.subscriptionNodeMissing ? (
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-amber-500"
                          aria-label={t('节点已从订阅移除', 'Removed from subscription')}
                        />
                      ) : null}
                    </div>

                    <div>
                      <ProtocolBadge protocol={node.protocol} />
                    </div>

                    <div className="truncate font-mono text-[11px] text-ink-secondary">
                      {node.host}:{node.port}
                    </div>

                    <div className="min-w-0">
                      {node.subscriptionNodeMissing ? (
                        <span className="text-amber-600 dark:text-amber-400">
                          {t('已下线', 'Missing')}
                        </span>
                      ) : checking ? (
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
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <AppModal
        isOpen={editOpen}
        onOpenChange={(next) => {
          if (!next && !editBusy) setEditOpen(false);
        }}
        title={t('编辑订阅', 'Edit subscription')}
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              isDisabled={editBusy}
              onPress={() => setEditOpen(false)}
              className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
            >
              {t('取消', 'Cancel')}
            </Button>
            <Button
              type="button"
              isDisabled={editBusy || !editName.trim()}
              onPress={() => {
                void handleSaveEdit();
              }}
              className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
            >
              {editBusy ? t('保存中', 'Saving') : t('保存', 'Save')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('订阅名称', 'Name')}
            </label>
            <input
              type="text"
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              className="ui-input h-9 w-full px-3 text-ui"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t(
                '替换订阅链接或节点内容（留空则仅改名）',
                'Replace subscription URL or nodes (leave empty to rename only)'
              )}
            </label>
            <textarea
              value={editSource}
              onChange={(event) => setEditSource(event.target.value)}
              rows={4}
              placeholder={
                subscription.kind === 'remote'
                  ? 'https://...'
                  : 'vless://..., ss://...'
              }
              className="ui-input w-full resize-none px-3 py-2 font-mono text-ui-xs"
            />
          </div>
        </div>
      </AppModal>

      <ConfirmDialog
        isOpen={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('删除订阅', 'Delete subscription')}
        description={t(
          `确定删除订阅「${subscription.name}」及其未绑定的节点吗？若有环境正在使用其中节点，需先解绑。`,
          `Delete "${subscription.name}" and its nodes? Unbind any profiles using its nodes first.`
        )}
        confirmLabel={t('删除', 'Delete')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={() => {
          void removeSubscription(subscription.id)
            .then(() => {
              setDeleteOpen(false);
              onDeleted?.();
              showNotification('info', t('订阅已删除', 'Subscription deleted'));
            })
            .catch(() => {
              setDeleteOpen(false);
            });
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
