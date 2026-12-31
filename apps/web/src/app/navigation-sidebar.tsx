import { useMemo, useState } from 'react';
import {
  Bot,
  Copy,
  ExternalLink,
  Globe,
  Network,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  ChromeEnvironment,
  ManagedProxy,
  ProxySubscription,
  WorkspaceSelection,
} from '@mirage/shared-util-domain';
import {
  ContextMenu,
  MirageLogo,
  ProfileAvatar,
  cn,
  type ContextMenuItem,
} from '@mirage/shared-ui';
import { systemApi } from '@mirage/shared-util-desktop';
import { useI18n } from '@mirage/shared-util-i18n';

export interface NavigationSidebarProps {
  readonly selection: WorkspaceSelection;
  readonly onSelect: (next: WorkspaceSelection) => void;
  readonly collapsed: boolean;
  readonly environments: readonly ChromeEnvironment[];
  readonly proxies: readonly ManagedProxy[];
  readonly subscriptions: readonly ProxySubscription[];
  readonly refreshingSubscriptionIds: readonly string[];
  readonly onNewProfile: () => void;
  readonly onAddSubscription: () => void;
  readonly onRefreshSubscription: (id: string) => void;
  readonly onDeleteSubscription?: (id: string) => void;
  readonly onLaunchProfile?: (env: ChromeEnvironment) => void;
  readonly onFocusProfile?: (env: ChromeEnvironment) => void;
  readonly onStopProfile?: (env: ChromeEnvironment) => void;
  readonly onCloneProfile?: (env: ChromeEnvironment) => void;
  readonly onDeleteProfile?: (env: ChromeEnvironment) => void;
}

export function NavigationSidebar({
  selection,
  onSelect,
  collapsed,
  environments,
  proxies,
  subscriptions,
  refreshingSubscriptionIds,
  onNewProfile,
  onAddSubscription,
  onRefreshSubscription,
  onDeleteSubscription,
  onLaunchProfile,
  onFocusProfile,
  onStopProfile,
  onCloneProfile,
  onDeleteProfile,
}: NavigationSidebarProps) {
  const { t } = useI18n();
  const isMac = systemApi.getPlatform() === 'darwin';
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  const proxyById = useMemo(() => {
    const map = new Map<string, ManagedProxy>();
    for (const proxy of proxies) map.set(proxy.id, proxy);
    return map;
  }, [proxies]);

  const manualProxies = useMemo(
    () => proxies.filter((proxy) => !proxy.subscriptionId && !proxy.isBuiltin),
    [proxies]
  );

  const openProfileMenu = (
    env: ChromeEnvironment,
    x: number,
    y: number
  ) => {
    const items: ContextMenuItem[] = [];
    if (env.isRunning) {
      if (onFocusProfile) {
        items.push({
          id: 'focus',
          label: t('切换到窗口', 'Switch to window'),
          icon: <ExternalLink className="h-3.5 w-3.5" />,
          onSelect: () => onFocusProfile(env),
        });
      }
      if (onStopProfile) {
        items.push({
          id: 'stop',
          label: t('结束运行', 'Stop'),
          icon: <Square className="h-3.5 w-3.5" />,
          onSelect: () => onStopProfile(env),
        });
      }
    } else if (onLaunchProfile) {
      items.push({
        id: 'launch',
        label: t('启动浏览器', 'Launch browser'),
        icon: <Play className="h-3.5 w-3.5" />,
        onSelect: () => onLaunchProfile(env),
      });
    }
    if (onCloneProfile) {
      items.push({
        id: 'clone',
        label: t('复制环境', 'Clone'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => onCloneProfile(env),
      });
    }
    if (onDeleteProfile) {
      items.push({
        id: 'delete',
        label: t('移入回收站', 'Move to trash'),
        icon: <Trash2 className="h-3.5 w-3.5" />,
        destructive: true,
        disabled: env.isRunning,
        onSelect: () => onDeleteProfile(env),
      });
    }
    if (items.length > 0) {
      setContextMenu({ x, y, items });
    }
  };

  const openSubscriptionMenu = (
    sub: ProxySubscription,
    x: number,
    y: number
  ) => {
    const items: ContextMenuItem[] = [
      {
        id: 'refresh',
        label: t('刷新订阅', 'Refresh subscription'),
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => onRefreshSubscription(sub.id),
      },
    ];
    if (onDeleteSubscription) {
      items.push({
        id: 'delete',
        label: t('删除订阅', 'Delete subscription'),
        icon: <Trash2 className="h-3.5 w-3.5" />,
        destructive: true,
        onSelect: () => onDeleteSubscription(sub.id),
      });
    }
    setContextMenu({ x, y, items });
  };

  if (collapsed) {
    return (
      <aside className="ui-rail-gradient flex h-full w-[60px] shrink-0 flex-col items-center border-r border-line py-2">
        <div
          className={cn(
            'desktop-drag-region flex h-10 w-full shrink-0 items-center justify-center',
            isMac && 'pt-3'
          )}
        >
          <MirageLogo className="h-7 w-7 shrink-0" />
        </div>

        <div className="mt-2 flex flex-1 flex-col items-center gap-1.5">
          <button
            type="button"
            title={t('环境', 'Profiles')}
            onClick={() => {
              const first = environments[0];
              if (first) onSelect({ kind: 'profile', id: first.id });
            }}
            className={cn(
              'flex h-9 w-9 cursor-pointer items-center justify-center rounded-item transition-colors',
              selection.kind === 'profile'
                ? 'bg-surface/90 text-ink shadow-card'
                : 'text-ink-secondary hover:bg-surface/50 hover:text-ink'
            )}
          >
            <Globe className="h-4 w-4" />
          </button>

          {subscriptions[0] || manualProxies.length > 0 ? (
            <button
              type="button"
              title={t('订阅', 'Subscriptions')}
              onClick={() => {
                if (subscriptions[0]) {
                  onSelect({ kind: 'subscription', id: subscriptions[0].id });
                } else {
                  onSelect({ kind: 'standalone-proxies' });
                }
              }}
              className={cn(
                'flex h-9 w-9 cursor-pointer items-center justify-center rounded-item transition-colors',
                selection.kind === 'subscription' ||
                  selection.kind === 'standalone-proxies'
                  ? 'bg-surface/90 text-ink shadow-card'
                  : 'text-ink-secondary hover:bg-surface/50 hover:text-ink'
              )}
            >
              <Radio className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </aside>
    );
  }

  return (
    <aside className="ui-rail-gradient flex h-full w-[264px] shrink-0 flex-col border-r border-line">
      <div
        className={cn(
          'desktop-drag-region flex h-12 shrink-0 items-center gap-2 px-4',
          isMac && 'pt-3 pl-[72px]'
        )}
      >
        <MirageLogo className="h-7 w-7 shrink-0" />
        <span className="truncate text-[14px] font-semibold tracking-tight text-ink">
          Mirage
        </span>
      </div>

      <nav
        aria-label={t('主工作台导航', 'Workspace navigation')}
        className="ui-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-2"
      >
        <section className="flex flex-col gap-0.5">
          <div className="px-2 pb-1 text-[11px] font-semibold text-ink-subtle">
            {t('环境', 'Profiles')}
          </div>

          {environments.length === 0 ? (
            <div className="px-2 py-2 text-ui-xs text-ink-muted">
              {t('还没有环境', 'No profiles yet')}
            </div>
          ) : (
            environments.map((env) => {
              const active =
                selection.kind === 'profile' && selection.id === env.id;
              const bound = env.proxyId ? proxyById.get(env.proxyId) : undefined;
              const isProxied = Boolean(bound && !bound.isBuiltin);
              const isEphemeral = env.mode === 'ephemeral';
              const shortTz = env.followProxyTimezone
                ? t('跟随代理', 'Follow proxy')
                : env.timezone
                  ? env.timezone.split('/').pop()?.replace(/_/g, ' ')
                  : isProxied
                    ? t('跟随代理', 'Follow proxy')
                    : t('系统时区', 'System time');
              const subtitle = [
                isProxied ? bound?.name : t('直连', 'Direct'),
                shortTz,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <button
                  key={env.id}
                  type="button"
                  onClick={() => onSelect({ kind: 'profile', id: env.id })}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    openProfileMenu(env, event.clientX, event.clientY);
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-2 text-left transition-colors',
                    active
                      ? 'bg-[#2563EB]/10 ring-1 ring-[#2563EB]/25 dark:bg-[#3B82F6]/18 dark:ring-[#60A5FA]/30'
                      : 'hover:bg-surface/60'
                  )}
                >
                  <ProfileAvatar
                    id={env.id}
                    name={env.name}
                    size="sm"
                    className="h-[30px] w-[30px] rounded-[8px] text-[13px]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'truncate text-[13px]',
                          active
                            ? 'font-semibold text-ink'
                            : 'font-medium text-ink'
                        )}
                      >
                        {env.name}
                      </span>
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none',
                          isEphemeral
                            ? 'bg-orange-500/15 text-orange-600 dark:text-orange-300'
                            : 'bg-[#2563EB]/12 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#60A5FA]'
                        )}
                      >
                        {isEphemeral ? t('临时', 'Temp') : t('持久', 'Saved')}
                      </span>
                      {env.isRunning ? (
                        (env.activeCdpSessions ?? 0) > 0 ? (
                          <span
                            title={t('AI 正在操控此环境', 'Controlled by an AI agent')}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-violet-700 dark:bg-violet-400/20 dark:text-violet-300"
                          >
                            <Bot className="h-2.5 w-2.5" />
                            <span>AI</span>
                          </span>
                        ) : (
                          <span
                            title={t('运行中', 'Running')}
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                          />
                        )
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                      {subtitle}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </section>

        <section className="flex flex-col gap-0.5">
          <div className="px-2 pb-1 text-[11px] font-semibold text-ink-subtle">
            {t('订阅', 'Subscriptions')}
          </div>

          {subscriptions.length === 0 && manualProxies.length === 0 ? (
            <div className="px-2 py-2 text-ui-xs text-ink-muted">
              {t('还没有订阅', 'No subscriptions yet')}
            </div>
          ) : null}

          {subscriptions.map((sub) => {
            const active =
              selection.kind === 'subscription' && selection.id === sub.id;
            const refreshing = refreshingSubscriptionIds.includes(sub.id);
            const topProtocols = Object.keys(sub.protocolCounts || {})
              .slice(0, 2)
              .map((p) => p.toUpperCase());
            const subSubtitle = [
              t(`${sub.nodeCount} 个节点`, `${sub.nodeCount} nodes`),
              ...topProtocols,
            ].join(' · ');

            return (
              <div
                key={sub.id}
                onClick={() => onSelect({ kind: 'subscription', id: sub.id })}
                onContextMenu={(event) => {
                  event.preventDefault();
                  openSubscriptionMenu(sub, event.clientX, event.clientY);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelect({ kind: 'subscription', id: sub.id });
                  }
                }}
                className={cn(
                  'group flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-2 text-left transition-colors',
                  active
                    ? 'bg-[#2563EB]/10 ring-1 ring-[#2563EB]/25 dark:bg-[#3B82F6]/18 dark:ring-[#60A5FA]/30'
                    : 'hover:bg-surface/60'
                )}
              >
                <div className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
                  <Radio className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-ink">
                    {sub.name}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                    {subSubtitle}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={refreshing}
                  title={t('刷新订阅', 'Refresh')}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRefreshSubscription(sub.id);
                  }}
                  className={cn(
                    'cursor-pointer rounded p-1 text-ink-muted transition-opacity hover:bg-surface-muted hover:text-ink',
                    refreshing
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  )}
                >
                  <RefreshCw
                    className={cn('h-3 w-3', refreshing && 'animate-spin')}
                  />
                </button>
              </div>
            );
          })}

          {manualProxies.length > 0 ? (
            <button
              type="button"
              onClick={() => onSelect({ kind: 'standalone-proxies' })}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-2 text-left transition-colors',
                selection.kind === 'standalone-proxies'
                  ? 'bg-[#2563EB]/10 ring-1 ring-[#2563EB]/25 dark:bg-[#3B82F6]/18 dark:ring-[#60A5FA]/30'
                  : 'hover:bg-surface/60'
              )}
            >
              <div className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm">
                <Network className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-ink">
                  {t('手动节点', 'Manual nodes')}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                  {t(
                    `${manualProxies.length} 个节点`,
                    `${manualProxies.length} nodes`
                  )}
                </div>
              </div>
            </button>
          ) : null}
        </section>
      </nav>

      <div className="flex h-11 shrink-0 items-center gap-4 border-t border-line px-3.5">
        <button
          type="button"
          onClick={onNewProfile}
          className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[#2563EB] transition-opacity hover:opacity-80 dark:text-[#60A5FA]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('新建环境', 'New profile')}</span>
        </button>
        <button
          type="button"
          onClick={onAddSubscription}
          className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[#2563EB] transition-opacity hover:opacity-80 dark:text-[#60A5FA]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('添加订阅', 'Add subscription')}</span>
        </button>
      </div>

      <ContextMenu
        open={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        items={contextMenu?.items ?? []}
        onClose={() => setContextMenu(null)}
      />
    </aside>
  );
}
