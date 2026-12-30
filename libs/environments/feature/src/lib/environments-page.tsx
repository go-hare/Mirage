import { useMemo, useState } from 'react';
import {
  Globe,
  LayoutGrid,
  Play,
  Plus,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import {
  collectTagStats,
  formatProxyDisplayName,
  matchesTagFilter,
  type BatchCreateEnvironmentsInput,
  type BrowserEngineType,
  type ChromeEnvironment,
  type EnvironmentHealthReport,
  type LaunchConsistencyReport,
  type ManagedProxy,
  type RunStatus,
} from '@mirage/shared-util-domain';
import { environmentApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import {
  Button,
  ConfirmDialog,
  ContextMenu,
  EmptyState,
  cn,
} from '@mirage/shared-ui';
import { formatGroupLabel, pluralizeEn, useI18n } from '@mirage/shared-util-i18n';
import { CreateEnvironmentModal } from './create-environment-modal';
import { EnvironmentDetailsPanel } from './environment-details-panel';
import {
  CookieTransferDialog,
  EnvironmentHealthDialog,
  HumanTypingDialog,
  LaunchGuardDialog,
} from './environment-dialogs';
import { EnvironmentTableRow } from './environment-table-row';

export interface EnvironmentsPageProps {
  readonly environments: readonly ChromeEnvironment[];
  readonly allGroups: readonly string[];
  readonly currentGroup: string;
  readonly favoritesOnly: boolean;
  readonly managedProxies: readonly ManagedProxy[];
  readonly loading: boolean;
  readonly hasFingerprintKernel: boolean;
  readonly requireHealthCheckOnLaunch: boolean;
  readonly overlayDetails: boolean;
  readonly onInspectProxyLogs: (proxyId: string) => void;
  readonly onNavigateComponents: () => void;
  readonly onNavigateProxies: () => void;
}

export function EnvironmentsPage({
  environments,
  allGroups,
  currentGroup,
  favoritesOnly,
  managedProxies,
  loading,
  hasFingerprintKernel,
  requireHealthCheckOnLaunch,
  overlayDetails,
  onInspectProxyLogs,
  onNavigateComponents,
  onNavigateProxies,
}: EnvironmentsPageProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);

  const selectedEnvId = useEnvironmentStore((s) => s.selectedEnvId);
  const detailsOpen = useEnvironmentStore((s) => s.detailsOpen);
  const favoriteIds = useEnvironmentStore((s) => s.favoriteIds);
  const setSelectedEnvId = useEnvironmentStore((s) => s.setSelectedEnvId);
  const setDetailsOpen = useEnvironmentStore((s) => s.setDetailsOpen);
  const toggleFavorite = useEnvironmentStore((s) => s.toggleFavorite);
  const createEnvironment = useEnvironmentStore((s) => s.createEnvironment);
  const batchCreateEnvironments = useEnvironmentStore(
    (s) => s.batchCreateEnvironments
  );
  const cloneEnvironment = useEnvironmentStore((s) => s.cloneEnvironment);
  const launchEnvironment = useEnvironmentStore((s) => s.launchEnvironment);
  const closeEnvironment = useEnvironmentStore((s) => s.closeEnvironment);
  const deleteEnvironment = useEnvironmentStore((s) => s.deleteEnvironment);
  const updateEnvironment = useEnvironmentStore((s) => s.updateEnvironment);
  const regenerateFingerprint = useEnvironmentStore(
    (s) => s.regenerateFingerprint
  );
  const refreshEnvironments = useEnvironmentStore((s) => s.refreshEnvironments);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<RunStatus>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null);
  const [cookieEnv, setCookieEnv] = useState<ChromeEnvironment | null>(null);
  const [typingEnv, setTypingEnv] = useState<ChromeEnvironment | null>(null);
  const [healthState, setHealthState] = useState<{
    env: ChromeEnvironment;
    report: EnvironmentHealthReport | null;
    mode: 'inspect' | 'launch';
  } | null>(null);
  const [guardState, setGuardState] = useState<{
    env: ChromeEnvironment;
    report: LaunchConsistencyReport;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    env: ChromeEnvironment;
    x: number;
    y: number;
  } | null>(null);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const proxyMap = useMemo(() => {
    const map = new Map<string, ManagedProxy>();
    for (const proxy of managedProxies) {
      map.set(proxy.id, proxy);
    }
    return map;
  }, [managedProxies]);

  const tagStats = useMemo(
    () => collectTagStats(environments.map((e) => ({ tags: e.tags }))),
    [environments]
  );

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return environments.filter((env) => {
      if (statusFilter === 'running' && !env.isRunning) return false;
      if (statusFilter === 'stopped' && env.isRunning) return false;
      if (!matchesTagFilter(env.tags, selectedTags, 'all')) return false;
      if (!keyword) return true;
      return [env.name, env.notes, env.groupName, ...(env.tags || [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(keyword);
    });
  }, [environments, search, statusFilter, selectedTags]);

  const runningCount = useMemo(
    () => environments.filter((env) => env.isRunning).length,
    [environments]
  );
  const selectedEnv = useMemo(
    () => environments.find((env) => env.id === selectedEnvId) || null,
    [environments, selectedEnvId]
  );
  const selectedCheckedIds = filtered
    .map((env) => env.id)
    .filter((id) => checkedIds.has(id));
  const selectedRunningCount = filtered.filter(
    (env) => checkedIds.has(env.id) && env.isRunning
  ).length;
  const selectedStoppedCount = selectedCheckedIds.length - selectedRunningCount;

  const getProxyLabel = (env: ChromeEnvironment) => {
    if (env.proxyId) {
      const proxy = proxyMap.get(env.proxyId);
      if (proxy) return formatProxyDisplayName(proxy, t);
    }
    return env.proxyLabel || t('本机直连', 'Direct');
  };

  const handleLaunchWithGuard = async (env: ChromeEnvironment) => {
    if (!environmentApi.isAvailable()) {
      await launchEnvironment(env.id);
      return;
    }
    try {
      const report = await environmentApi.checkLaunchConsistency(env.id);
      if (report && !report.ok && report.issues.length > 0) {
        setGuardState({ env, report });
        return;
      }
    } catch {
      // Proceed to launch or health check if consistency API is absent
    }
    if (requireHealthCheckOnLaunch) {
      try {
        const health = await environmentApi.inspectHealth(env.id);
        if (health && health.overall !== 'pass') {
          setHealthState({ env, report: health, mode: 'launch' });
          return;
        }
      } catch (error) {
        showNotification('error', formatDesktopError(error, locale));
        return;
      }
    }
    await launchEnvironment(env.id);
  };

  const handleInspectHealth = async (env: ChromeEnvironment) => {
    setHealthState({ env, report: null, mode: 'inspect' });
    try {
      const report = await environmentApi.inspectHealth(env.id);
      setHealthState({ env, report, mode: 'inspect' });
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
      setHealthState(null);
    }
  };

  const handleCreateSingle = async (
    name: string,
    groupName: string,
    notes: string,
    options?: {
      browserEngine?: BrowserEngineType;
      proxyId?: string;
      tags?: string[];
    }
  ) => {
    const created = await createEnvironment(name, groupName, notes, options);
    showNotification('success', t(`已创建环境“${created.name}”`, `Created "${created.name}"`));
  };

  const handleCreateBatch = async (payload: BatchCreateEnvironmentsInput) => {
    const created = await batchCreateEnvironments(payload);
    showNotification(
      'success',
      t(
        `已批量创建 ${created.length} 个环境`,
        `Created ${pluralizeEn(created.length, 'profile', 'profiles')}`
      )
    );
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargets || deleteTargets.length === 0) return;
    try {
      if (deleteTargets.length === 1) {
        await deleteEnvironment(deleteTargets[0]);
      } else {
        await environmentApi.batchAction({
          ids: deleteTargets,
          action: 'delete',
        });
        await refreshEnvironments();
      }
      setCheckedIds(new Set());
      setDeleteTargets(null);
      showNotification('success', t('已移入回收站', 'Moved to trash'));
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
      setDeleteTargets(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-ui-lg font-semibold text-ink">
              {favoritesOnly
                ? t('收藏环境', 'Favorites')
                : formatGroupLabel(currentGroup, locale)}
            </h2>
            <p className="mt-0.5 text-ui-xs text-ink-muted">
              {t(
                `${environments.length} 个环境 · ${runningCount} 个运行中`,
                `${pluralizeEn(environments.length, 'profile', 'profiles')} · ${runningCount} running`
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-8 w-[220px] items-center gap-1.5 rounded-control border border-line bg-surface/90 px-2.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label={t('搜索环境', 'Search profiles')}
                placeholder={t('搜索名称、标签或备注', 'Search name, tag, or notes')}
                className="min-w-0 flex-1 bg-transparent text-ui-xs text-ink outline-none placeholder:text-ink-subtle"
              />
            </div>

            <Button
              type="button"
              variant="ghost"
              onPress={() => {
                void environmentApi.tileWindows({ mode: 'grid' });
              }}
              className="ui-btn-secondary h-8 rounded-control px-3 text-ui-xs font-medium"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>{t('平铺窗口', 'Tile windows')}</span>
            </Button>

            <Button
              type="button"
              onPress={() => setCreateOpen(true)}
              className="ui-btn-primary h-8 rounded-control px-3.5 text-ui-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('新建环境', 'New profile')}</span>
            </Button>
          </div>
        </header>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line-subtle px-5 py-2">
          {(['all', 'running', 'stopped'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={statusFilter === mode}
              onClick={() => setStatusFilter(mode)}
              className={cn(
                'h-7 cursor-pointer rounded-chip px-2.5 text-ui-xs font-medium transition-colors',
                statusFilter === mode
                  ? 'bg-brand-violet-soft text-brand-violet'
                  : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
              )}
            >
              {mode === 'all'
                ? t('全部', 'All')
                : mode === 'running'
                  ? t('运行中', 'Running')
                  : t('已停止', 'Stopped')}
            </button>
          ))}

          {tagStats.slice(0, 6).map((stat) => {
            const active = selectedTags.includes(stat.tag);
            return (
              <button
                key={stat.tag}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  setSelectedTags((prev) =>
                    prev.includes(stat.tag)
                      ? prev.filter((item) => item !== stat.tag)
                      : [...prev, stat.tag]
                  )
                }
                className={cn(
                  'h-6 cursor-pointer rounded-full border px-2 text-[11px] transition-colors',
                  active
                    ? 'border-brand-violet/30 bg-brand-violet-soft text-brand-violet'
                    : 'border-line bg-surface/70 text-ink-secondary hover:text-ink'
                )}
              >
                {stat.tag} ({stat.count})
              </button>
            );
          })}

          {selectedCheckedIds.length > 0 ? (
            <div className="ml-auto flex items-center gap-1.5">
              {selectedStoppedCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    for (const id of selectedCheckedIds) {
                      void launchEnvironment(id);
                    }
                  }}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-status-online-bg px-2.5 text-ui-xs font-medium text-status-online-ink"
                >
                  <Play className="h-3 w-3" />
                  <span>{t('启动', 'Launch')}</span>
                </button>
              ) : null}
              {selectedRunningCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    for (const id of selectedCheckedIds) {
                      void closeEnvironment(id);
                    }
                  }}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-surface-muted px-2.5 text-ui-xs font-medium text-ink"
                >
                  <Square className="h-3 w-3" />
                  <span>{t('关闭', 'Stop')}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setDeleteTargets(selectedCheckedIds)}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-danger-bg px-2.5 text-ui-xs font-medium text-danger"
              >
                <Trash2 className="h-3 w-3" />
                <span>{t(`删除 (${selectedCheckedIds.length})`, `Delete (${selectedCheckedIds.length})`)}</span>
              </button>
            </div>
          ) : null}
        </div>

        {!hasFingerprintKernel ? (
          <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-card border border-status-info/25 bg-status-info-bg px-3.5 py-2 text-ui-xs text-status-info-ink">
            <span>
              {t(
                '提示：尚未安装 Fingerprint Chromium 指纹内核，请先前往组件中心安装后再启动环境。',
                'Tip: Fingerprint Chromium kernel is not installed yet. Install it in Components before launching profiles.'
              )}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onNavigateProxies}
                className="cursor-pointer font-medium underline"
              >
                {t('管理代理', 'Manage proxies')}
              </button>
              <button
                type="button"
                onClick={onNavigateComponents}
                className="cursor-pointer font-medium underline"
              >
                {t('安装内核', 'Install kernel')}
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-3">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-panel border border-line bg-surface/80 shadow-card">
            <div className="grid shrink-0 grid-cols-[36px_32px_minmax(180px,1.5fr)_112px_minmax(120px,1fr)_96px_104px] items-center gap-2 border-b border-line bg-surface-muted/60 px-4 py-2 text-[11px] font-semibold text-ink-muted">
              <div className="flex items-center justify-center">
                <input
                  type="checkbox"
                  checked={
                    filtered.length > 0 &&
                    selectedCheckedIds.length === filtered.length
                  }
                  onChange={(event) =>
                    setCheckedIds(
                      event.target.checked
                        ? new Set(filtered.map((e) => e.id))
                        : new Set()
                    )
                  }
                  aria-label={t('全选环境', 'Select all profiles')}
                  className="h-3.5 w-3.5 rounded accent-brand-violet"
                />
              </div>
              <div />
              <div>{t('名称与标签', 'Name and tags')}</div>
              <div>{t('引擎', 'Engine')}</div>
              <div>{t('绑定代理', 'Proxy')}</div>
              <div>{t('状态', 'Status')}</div>
              <div className="pr-1.5 text-right">{t('操作', 'Actions')}</div>
            </div>

            {loading ? (
              <div className="flex flex-1 items-center justify-center text-ui-xs text-ink-muted">
                {t('正在加载环境列表', 'Loading profiles')}
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  icon={<Globe className="h-6 w-6" />}
                  title={
                    environments.length === 0
                      ? t('还没有创建浏览器环境', 'No browser profiles yet')
                      : t('没有匹配的环境', 'No matching profiles')
                  }
                  description={t(
                    '每个环境拥有独立数据目录、指纹种子与 Fail-Closed 代理隧道。',
                    'Each profile runs in an isolated directory with its own fingerprint seed and Fail-Closed proxy.'
                  )}
                  action={
                    <Button
                      type="button"
                      onPress={() => setCreateOpen(true)}
                      className="ui-btn-primary h-8 rounded-control px-4 text-ui-xs font-medium"
                    >
                      {t('新建第一个环境', 'Create first profile')}
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                {filtered.map((env) => (
                  <EnvironmentTableRow
                    key={env.id}
                    env={env}
                    proxyLabel={getProxyLabel(env)}
                    selected={selectedEnvId === env.id}
                    checked={checkedIds.has(env.id)}
                    favorite={favoriteSet.has(env.id)}
                    onSelect={() => {
                      setSelectedEnvId(env.id);
                      setDetailsOpen(true);
                    }}
                    onToggleCheck={() =>
                      setCheckedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(env.id)) next.delete(env.id);
                        else next.add(env.id);
                        return next;
                      })
                    }
                    onToggleFavorite={() => toggleFavorite(env.id)}
                    onContextMenu={(x, y) => setContextMenu({ env, x, y })}
                    onLaunch={() => {
                      void handleLaunchWithGuard(env);
                    }}
                    onClose={() => {
                      void closeEnvironment(env.id);
                    }}
                    onFocus={() => {
                      void environmentApi.focusWindow(env.id);
                    }}
                    onClone={() => {
                      void cloneEnvironment(env.id).then((cloned) => {
                        showNotification(
                          'success',
                          t(`已克隆“${cloned.name}”`, `Cloned "${cloned.name}"`)
                        );
                      });
                    }}
                    onOpenCookies={() => setCookieEnv(env)}
                    onOpenTyping={() => setTypingEnv(env)}
                    onDelete={() => setDeleteTargets([env.id])}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <EnvironmentDetailsPanel
        env={selectedEnv}
        open={Boolean(detailsOpen && selectedEnv)}
        overlay={overlayDetails}
        groups={allGroups}
        managedProxies={managedProxies}
        hasFingerprintKernel={hasFingerprintKernel}
        onClose={() => setDetailsOpen(false)}
        onLaunch={() => {
          if (selectedEnv) void handleLaunchWithGuard(selectedEnv);
        }}
        onStop={() => {
          if (selectedEnv) void closeEnvironment(selectedEnv.id);
        }}
        onSave={async (data) => {
          if (selectedEnv) {
            await updateEnvironment(selectedEnv.id, data, {
              throwOnError: true,
            });
          }
        }}
        onRegenerateFingerprint={() => {
          if (selectedEnv) {
            void regenerateFingerprint(selectedEnv.id).then((updated) => {
              if (updated) {
                showNotification(
                  'success',
                  t('已生成全新指纹种子', 'Fingerprint regenerated')
                );
              }
            });
          }
        }}
        onOpenCookies={() => {
          if (selectedEnv) setCookieEnv(selectedEnv);
        }}
        onOpenTyping={() => {
          if (selectedEnv) setTypingEnv(selectedEnv);
        }}
        onInspectHealth={() => {
          if (selectedEnv) void handleInspectHealth(selectedEnv);
        }}
        onInspectProxyLogs={onInspectProxyLogs}
        onDelete={() => {
          if (selectedEnv) setDeleteTargets([selectedEnv.id]);
        }}
      />

      <CreateEnvironmentModal
        open={createOpen}
        groups={allGroups}
        defaultGroup={currentGroup}
        managedProxies={managedProxies}
        hasFingerprintKernel={hasFingerprintKernel}
        onClose={() => setCreateOpen(false)}
        onCreateSingle={handleCreateSingle}
        onCreateBatch={handleCreateBatch}
      />

      <CookieTransferDialog env={cookieEnv} onClose={() => setCookieEnv(null)} />
      <HumanTypingDialog env={typingEnv} onClose={() => setTypingEnv(null)} />
      <EnvironmentHealthDialog
        env={healthState?.env || null}
        report={healthState?.report || null}
        mode={healthState?.mode}
        onClose={() => setHealthState(null)}
        onConfirmLaunch={() => {
          if (healthState) {
            const targetId = healthState.env.id;
            setHealthState(null);
            void launchEnvironment(targetId);
          }
        }}
      />
      <LaunchGuardDialog
        env={guardState?.env || null}
        report={guardState?.report || null}
        onCancel={() => setGuardState(null)}
        onForceLaunch={() => {
          if (guardState) {
            const targetId = guardState.env.id;
            setGuardState(null);
            void launchEnvironment(targetId);
          }
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTargets && deleteTargets.length > 0)}
        onOpenChange={(next) => {
          if (!next) setDeleteTargets(null);
        }}
        title={t('移入回收站', 'Move to trash')}
        description={t(
          `将把 ${deleteTargets?.length ?? 0} 个环境移至回收站，可随时恢复。`,
          `Move ${deleteTargets?.length ?? 0} profile(s) to Trash. You can restore them later.`
        )}
        confirmLabel={t('移入回收站', 'Move to trash')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={handleConfirmDelete}
      />

      <ContextMenu
        open={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        onClose={() => setContextMenu(null)}
        items={
          contextMenu
            ? [
                {
                  id: 'toggle',
                  label: contextMenu.env.isRunning
                    ? t('关闭环境', 'Stop profile')
                    : t('启动环境', 'Launch profile'),
                  onSelect: () => {
                    if (contextMenu.env.isRunning) {
                      void closeEnvironment(contextMenu.env.id);
                    } else {
                      void handleLaunchWithGuard(contextMenu.env);
                    }
                  },
                },
                {
                  id: 'clone',
                  label: t('克隆环境', 'Clone profile'),
                  onSelect: () => {
                    void cloneEnvironment(contextMenu.env.id);
                  },
                },
                {
                  id: 'delete',
                  label: t('移入回收站', 'Move to trash'),
                  destructive: true,
                  onSelect: () => setDeleteTargets([contextMenu.env.id]),
                },
              ]
            : []
        }
      />
    </div>
  );
}
