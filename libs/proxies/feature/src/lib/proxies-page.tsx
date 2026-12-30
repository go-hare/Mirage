import { type FormEvent, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Globe,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createEmptyProxyEditor,
  formatProxyDisplayName,
  type BatchImportProxiesResult,
  type ChromeEnvironment,
  type ManagedProxy,
  type ProxyConfigView,
  type ProxyCoreInfo,
  type ProxyEditorState,
  type ProxyInput,
  type RunStatus,
} from '@mirage/shared-util-domain';
import { environmentApi, proxyApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useProxyStore } from '@mirage/proxies-data-access';
import {
  AppModal,
  Button,
  ConfirmDialog,
  ContextMenu,
  EmptyState,
  cn,
} from '@mirage/shared-ui';
import { pluralizeEn, useI18n } from '@mirage/shared-util-i18n';
import { BatchImportProxiesDialog } from './batch-import-proxies-dialog';
import { ProxyConfigDrawer } from './proxy-config-drawer';
import { ProxyDetailsPanel } from './proxy-details-panel';
import { ProxyEditorDrawer } from './proxy-editor-drawer';
import { ProxyTableRow } from './proxy-table-row';

export interface ProxiesPageProps {
  readonly proxies: readonly ManagedProxy[];
  readonly environments: readonly ChromeEnvironment[];
  readonly coreInfo: ProxyCoreInfo | null;
  readonly loading: boolean;
  readonly loadError: string;
  readonly selectedProxyId: string | null;
  readonly onSelectProxy: (id: string | null) => void;
  readonly detailsOpen: boolean;
  readonly onToggleDetails: (open?: boolean) => void;
  readonly overlayDetails: boolean;
  readonly onRefreshProxies: () => void;
  readonly onEnvironmentChanged: () => Promise<void>;
  readonly onInspectLogs: (proxyId: string) => void;
  readonly standaloneOnly?: boolean;
}

type SortKey = 'original' | 'name' | 'status';

function buildProxyInput(editor: ProxyEditorState): ProxyInput {
  const name = editor.name.trim();
  if (editor.mode === 'direct') {
    return {
      ...(editor.id ? { id: editor.id } : {}),
      name,
      mode: 'direct',
      interfaceName: editor.interfaceName,
      dnsPreset: editor.dnsPreset,
      ipVersion: editor.ipVersion,
      preferIpv4: editor.preferIpv4,
    };
  }
  if (editor.mode === 'paste') {
    return {
      ...(editor.id ? { id: editor.id } : {}),
      name,
      mode: 'paste',
      config: editor.config.trim(),
      ipVersion: editor.ipVersion,
      ...(editor.rotationUrl.trim()
        ? { rotationUrl: editor.rotationUrl.trim() }
        : {}),
    };
  }
  return {
    ...(editor.id ? { id: editor.id } : {}),
    name,
    mode: 'simple',
    protocol: editor.protocol,
    host: editor.host.trim(),
    port: Number(editor.port),
    username: editor.username.trim(),
    ...(editor.password ? { password: editor.password } : {}),
    ipVersion: editor.ipVersion,
    ...(editor.rotationUrl.trim()
      ? { rotationUrl: editor.rotationUrl.trim() }
      : {}),
  };
}

export function ProxiesPage({
  proxies,
  environments,
  coreInfo,
  loading,
  loadError,
  selectedProxyId,
  onSelectProxy,
  detailsOpen,
  onToggleDetails,
  overlayDetails,
  onRefreshProxies,
  onEnvironmentChanged,
  onInspectLogs,
  standaloneOnly = false,
}: ProxiesPageProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const busyId = useProxyStore((s) => s.busyId);
  const refreshingExitIds = useProxyStore((s) => s.refreshingExitIds);
  const networkInterfaces = useProxyStore((s) => s.networkInterfaces);
  const loadNetworkInterfaces = useProxyStore((s) => s.loadNetworkInterfaces);
  const saveProxy = useProxyStore((s) => s.saveProxy);
  const deleteProxy = useProxyStore((s) => s.deleteProxy);
  const startProxy = useProxyStore((s) => s.startProxy);
  const stopProxy = useProxyStore((s) => s.stopProxy);
  const checkExit = useProxyStore((s) => s.checkExit);
  const rotateExit = useProxyStore((s) => s.rotateExit);
  const batchImport = useProxyStore((s) => s.batchImport);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<RunStatus>('all');
  const [sortBy, setSortBy] = useState<SortKey>('original');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<ProxyEditorState | null>(null);
  const [editorBusy, setEditorBusy] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [loadingInterfaces, setLoadingInterfaces] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null);
  const [assignProxy, setAssignProxy] = useState<ManagedProxy | null>(null);
  const [assignEnvId, setAssignEnvId] = useState('');
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchPrefix, setBatchPrefix] = useState(() => t('代理', 'Proxy'));
  const [batchSkipDuplicates, setBatchSkipDuplicates] = useState(true);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchResult, setBatchResult] =
    useState<BatchImportProxiesResult | null>(null);
  const [configProxyId, setConfigProxyId] = useState<string | null>(null);
  const [configView, setConfigView] = useState<ProxyConfigView | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState('');
  const [contextMenu, setContextMenu] = useState<{
    proxy: ManagedProxy;
    x: number;
    y: number;
  } | null>(null);

  const visibleProxies = useMemo(
    () =>
      standaloneOnly ? proxies.filter((proxy) => !proxy.subscriptionId) : proxies,
    [proxies, standaloneOnly]
  );

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const list = visibleProxies.filter((proxy) => {
      if (statusFilter === 'running' && proxy.status !== 'running') return false;
      if (statusFilter === 'stopped' && proxy.status === 'running') return false;
      if (!keyword) return true;
      return [
        proxy.name,
        proxy.protocol,
        proxy.host,
        proxy.localAddress,
        proxy.exitInfo?.ip,
        proxy.exitInfo?.country,
        proxy.exitInfo?.city,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(keyword);
    });
    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortBy === 'status') {
      return [...list].sort((a, b) =>
        a.status === b.status ? 0 : a.status === 'running' ? -1 : 1
      );
    }
    return list;
  }, [visibleProxies, search, statusFilter, sortBy]);

  const runningCount = useMemo(
    () => visibleProxies.filter((p) => p.status === 'running').length,
    [visibleProxies]
  );

  const selectedProxy = useMemo(
    () => proxies.find((p) => p.id === selectedProxyId) || null,
    [proxies, selectedProxyId]
  );

  const boundByProxy = useMemo(() => {
    const map = new Map<string, ChromeEnvironment[]>();
    for (const env of environments) {
      if (!env.proxyId) continue;
      const list = map.get(env.proxyId) ?? [];
      list.push(env);
      map.set(env.proxyId, list);
    }
    return map;
  }, [environments]);

  const selectableIds = filtered.filter((p) => !p.isBuiltin).map((p) => p.id);
  const selectedIds = selectableIds.filter((id) => checkedIds.has(id));

  const handleOpenCreate = () => {
    setEditorError('');
    setEditor({ ...createEmptyProxyEditor(), mode: 'paste' });
    setLoadingInterfaces(true);
    void loadNetworkInterfaces().finally(() => setLoadingInterfaces(false));
  };

  const handleOpenEdit = async (proxy: ManagedProxy) => {
    setEditorError('');
    setLoadingInterfaces(true);
    void loadNetworkInterfaces().finally(() => setLoadingInterfaces(false));
    const base: ProxyEditorState = {
      ...createEmptyProxyEditor(),
      mode: proxy.mode === 'direct' ? 'direct' : 'simple',
      id: proxy.id,
      isBuiltin: proxy.isBuiltin,
      name: proxy.name,
      host: proxy.host,
      port: proxy.port ? String(proxy.port) : '',
      username: proxy.username,
      hasPassword: proxy.hasPassword,
      interfaceName: proxy.interfaceName || '',
      dnsPreset: proxy.dnsPreset || 'alidns',
      ipVersion: proxy.ipVersion || 'dual',
      preferIpv4: Boolean(proxy.preferIpv4),
    };
    setEditor(base);
    if (proxyApi.isAvailable()) {
      try {
        const draft = await proxyApi.getEditor(proxy.id);
        setEditor((prev) =>
          prev && prev.id === proxy.id
            ? {
                ...prev,
                mode: draft.mode === 'json' ? 'paste' : draft.mode,
                config: draft.config || prev.config,
                rotationUrl: draft.rotationUrl || '',
                interfaceName: draft.interfaceName || prev.interfaceName,
                dnsPreset: draft.dnsPreset || prev.dnsPreset,
                ipVersion: draft.ipVersion || prev.ipVersion,
                preferIpv4: Boolean(draft.preferIpv4),
              }
            : prev
        );
      } catch {
        // Keep base fields if editor fetch fails
      }
    }
  };

  const handleSubmitEditor = async (event: FormEvent) => {
    event.preventDefault();
    if (!editor) return;
    if (!editor.name.trim()) {
      setEditorError(t('请填写代理名称', 'Please enter a proxy name'));
      return;
    }
    setEditorBusy(true);
    setEditorError('');
    try {
      await saveProxy(buildProxyInput(editor));
      showNotification('success', t('代理已保存', 'Proxy saved'));
      setEditor(null);
    } catch (error) {
      setEditorError(formatDesktopError(error, locale));
    } finally {
      setEditorBusy(false);
    }
  };

  const handleInspectConfig = async (proxyId: string, reveal = false) => {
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

  const handleConfirmDelete = async () => {
    if (!deleteTargets || deleteTargets.length === 0) return;
    try {
      if (deleteTargets.length === 1) {
        await deleteProxy(deleteTargets[0]);
      } else {
        const res = await proxyApi.batchRemove(deleteTargets);
        onRefreshProxies();
        showNotification(
          'success',
          t(
            `已删除 ${res.removedCount} 个代理`,
            `Deleted ${pluralizeEn(res.removedCount, 'proxy', 'proxies')}`
          )
        );
      }
      setCheckedIds(new Set());
      setDeleteTargets(null);
    } catch {
      setDeleteTargets(null);
    }
  };

  const handleAssignSubmit = async () => {
    if (!assignProxy || !assignEnvId) return;
    try {
      await environmentApi.update(assignEnvId, { proxyId: assignProxy.id });
      await onEnvironmentChanged();
      showNotification('success', t('代理已分配给环境', 'Proxy assigned'));
      setAssignProxy(null);
      setAssignEnvId('');
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleBatchImport = async () => {
    setBatchBusy(true);
    try {
      const res = await batchImport({
        text: batchText,
        namePrefix: batchPrefix.trim() || undefined,
        skipDuplicates: batchSkipDuplicates,
      });
      setBatchResult(res);
      showNotification(
        'success',
        t(
          `成功导入 ${res.imported.length} 个代理`,
          `Imported ${pluralizeEn(res.imported.length, 'proxy', 'proxies')}`
        )
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchCheck = () => {
    const targets =
      selectedIds.length > 0
        ? filtered.filter((p) => selectedIds.includes(p.id))
        : filtered;
    for (const target of targets) {
      if (target.status === 'running') {
        void checkExit(target.id);
      }
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-ui-lg font-semibold text-ink">
              {t('代理', 'Proxies')}
            </h2>
            <p className="mt-0.5 text-ui-xs text-ink-muted">
              {t(
                `${visibleProxies.length} 个代理 · ${runningCount} 项运行中`,
                `${pluralizeEn(visibleProxies.length, 'proxy', 'proxies')} · ${runningCount} running`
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
                aria-label={t('搜索代理', 'Search proxies')}
                placeholder={t('搜索名称、地址或地区', 'Search name, host, or region')}
                className="min-w-0 flex-1 bg-transparent text-ui-xs text-ink outline-none placeholder:text-ink-subtle"
              />
            </div>

            <Button
              type="button"
              variant="ghost"
              onPress={() => {
                setBatchResult(null);
                setBatchOpen(true);
              }}
              className="ui-btn-secondary h-8 rounded-control px-3 text-ui-xs font-medium"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t('批量导入', 'Batch import')}</span>
            </Button>

            <Button
              type="button"
              onPress={handleOpenCreate}
              className="ui-btn-primary h-8 rounded-control px-3.5 text-ui-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('添加代理', 'Add proxy')}</span>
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

          <button
            type="button"
            onClick={() =>
              setSortBy((prev) =>
                prev === 'original'
                  ? 'name'
                  : prev === 'name'
                    ? 'status'
                    : 'original'
              )
            }
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip px-2.5 text-ui-xs text-ink-secondary hover:bg-surface-hover hover:text-ink"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span>
              {sortBy === 'original'
                ? t('默认排序', 'Default order')
                : sortBy === 'name'
                  ? t('按名称', 'By name')
                  : t('按状态', 'By status')}
            </span>
          </button>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={handleBatchCheck}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip px-2.5 text-ui-xs text-ink-secondary hover:bg-surface-hover hover:text-ink"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{t('批量测速', 'Check exit')}</span>
            </button>
            {selectedIds.length > 0 ? (
              <button
                type="button"
                onClick={() => setDeleteTargets(selectedIds)}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-danger-bg px-2.5 text-ui-xs font-medium text-danger"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {t(
                    `删除所选 (${selectedIds.length})`,
                    `Delete (${selectedIds.length})`
                  )}
                </span>
              </button>
            ) : null}
          </div>
        </div>

        {coreInfo && !coreInfo.available ? (
          <div className="mx-5 mt-3 rounded-card border border-status-warn/30 bg-status-warn-bg px-3.5 py-2 text-ui-xs text-status-warn-ink">
            {t(
              '未检测到内置 sing-box 代理核心，请重新安装 Mirage 后重试。',
              'Built-in sing-box core was not found. Reinstall Mirage and retry.'
            )}
          </div>
        ) : null}

        {loadError ? (
          <div className="mx-5 mt-3 rounded-card bg-danger-bg px-3.5 py-2 text-ui-xs text-danger">
            {loadError}
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-3">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-panel border border-line bg-surface/80 shadow-card">
            <div className="grid shrink-0 grid-cols-[36px_minmax(180px,1.4fr)_110px_minmax(140px,1fr)_96px_112px] items-center gap-2 border-b border-line bg-surface-muted/60 px-4 py-2 text-[11px] font-semibold text-ink-muted">
              <div className="flex items-center justify-center">
                <input
                  type="checkbox"
                  checked={
                    selectableIds.length > 0 &&
                    selectedIds.length === selectableIds.length
                  }
                  onChange={(event) =>
                    setCheckedIds(
                      event.target.checked ? new Set(selectableIds) : new Set()
                    )
                  }
                  aria-label={t('全选代理', 'Select all proxies')}
                  className="h-3.5 w-3.5 rounded accent-brand-violet"
                />
              </div>
              <div>{t('名称与地址', 'Name and endpoint')}</div>
              <div>{t('协议', 'Protocol')}</div>
              <div>{t('出口 IP', 'Exit IP')}</div>
              <div>{t('状态', 'Status')}</div>
              <div className="pr-1.5 text-right">{t('操作', 'Actions')}</div>
            </div>

            {loading ? (
              <div className="flex flex-1 items-center justify-center text-ui-xs text-ink-muted">
                {t('正在加载代理列表', 'Loading proxies')}
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  icon={<Globe className="h-6 w-6" />}
                  title={
                    visibleProxies.length === 0
                      ? t('还没有配置代理', 'No proxies yet')
                      : t('没有匹配的代理', 'No matching proxies')
                  }
                  description={t(
                    '添加 HTTP、SOCKS5 或常见加密代理节点，开启 Fail-Closed 零泄露防护。',
                    'Add HTTP, SOCKS5, or encrypted proxy nodes with Fail-Closed leak protection.'
                  )}
                  action={
                    <Button
                      type="button"
                      onPress={handleOpenCreate}
                      className="ui-btn-primary h-8 rounded-control px-4 text-ui-xs font-medium"
                    >
                      {t('添加第一个代理', 'Add first proxy')}
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                {filtered.map((proxy) => (
                  <ProxyTableRow
                    key={proxy.id}
                    proxy={proxy}
                    selected={selectedProxyId === proxy.id}
                    checked={checkedIds.has(proxy.id)}
                    busy={busyId === proxy.id}
                    checkingExit={refreshingExitIds.includes(proxy.id)}
                    boundCount={boundByProxy.get(proxy.id)?.length ?? 0}
                    onSelect={() => {
                      onSelectProxy(proxy.id);
                      onToggleDetails(true);
                    }}
                    onToggleCheck={() =>
                      setCheckedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(proxy.id)) next.delete(proxy.id);
                        else next.add(proxy.id);
                        return next;
                      })
                    }
                    onContextMenu={(x, y) => setContextMenu({ proxy, x, y })}
                    onStart={() => {
                      void startProxy(proxy.id);
                    }}
                    onStop={() => {
                      void stopProxy(proxy.id);
                    }}
                    onCheckExit={() => {
                      void checkExit(proxy.id);
                    }}
                    onEdit={() => {
                      void handleOpenEdit(proxy);
                    }}
                    onDelete={() => setDeleteTargets([proxy.id])}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <ProxyDetailsPanel
        proxy={selectedProxy}
        open={Boolean(detailsOpen && selectedProxy)}
        overlay={overlayDetails}
        busy={Boolean(selectedProxy && busyId === selectedProxy.id)}
        checkingExit={Boolean(
          selectedProxy && refreshingExitIds.includes(selectedProxy.id)
        )}
        boundEnvironments={
          selectedProxy ? boundByProxy.get(selectedProxy.id) ?? [] : []
        }
        onClose={() => onToggleDetails(false)}
        onStart={() => {
          if (selectedProxy) void startProxy(selectedProxy.id);
        }}
        onStop={() => {
          if (selectedProxy) void stopProxy(selectedProxy.id);
        }}
        onCheckExit={() => {
          if (selectedProxy) void checkExit(selectedProxy.id);
        }}
        onRotateIp={() => {
          if (selectedProxy) void rotateExit(selectedProxy.id);
        }}
        onInspectConfig={() => {
          if (selectedProxy) void handleInspectConfig(selectedProxy.id, false);
        }}
        onInspectLogs={() => {
          if (selectedProxy) onInspectLogs(selectedProxy.id);
        }}
        onAssign={() => {
          if (selectedProxy) {
            setAssignProxy(selectedProxy);
            setAssignEnvId(environments[0]?.id || '');
          }
        }}
        onEdit={() => {
          if (selectedProxy) void handleOpenEdit(selectedProxy);
        }}
        onDelete={() => {
          if (selectedProxy) setDeleteTargets([selectedProxy.id]);
        }}
      />

      <ProxyEditorDrawer
        editor={editor}
        onChange={setEditor}
        onClose={() => setEditor(null)}
        onSubmit={(event) => {
          void handleSubmitEditor(event);
        }}
        onTransferToBatch={(text) => {
          setEditor(null);
          setBatchText(text);
          setBatchResult(null);
          setBatchOpen(true);
        }}
        formError={editorError}
        busy={editorBusy}
        networkInterfaces={networkInterfaces}
        loadingInterfaces={loadingInterfaces}
        onRefreshInterfaces={() => {
          setLoadingInterfaces(true);
          void loadNetworkInterfaces().finally(() =>
            setLoadingInterfaces(false)
          );
        }}
      />

      <BatchImportProxiesDialog
        open={batchOpen}
        text={batchText}
        prefix={batchPrefix}
        skipDuplicates={batchSkipDuplicates}
        busy={batchBusy}
        result={batchResult}
        onTextChange={setBatchText}
        onPrefixChange={setBatchPrefix}
        onSkipDuplicatesChange={setBatchSkipDuplicates}
        onClose={() => setBatchOpen(false)}
        onImport={() => {
          void handleBatchImport();
        }}
      />

      <ProxyConfigDrawer
        open={Boolean(configProxyId)}
        loading={configLoading}
        error={configError}
        configView={configView}
        onToggleReveal={() => {
          if (configProxyId && configView) {
            void handleInspectConfig(configProxyId, configView.redacted);
          }
        }}
        onCopy={() => {
          if (configView?.json && navigator.clipboard) {
            void navigator.clipboard.writeText(configView.json);
            showNotification('success', t('配置已复制', 'Config copied'));
          }
        }}
        onClose={() => {
          setConfigProxyId(null);
          setConfigView(null);
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTargets && deleteTargets.length > 0)}
        onOpenChange={(next) => {
          if (!next) setDeleteTargets(null);
        }}
        title={t('确认删除代理', 'Delete proxies')}
        description={t(
          `将删除选中的 ${deleteTargets?.length ?? 0} 个代理配置。已绑定环境的代理需先解绑。`,
          `Delete ${deleteTargets?.length ?? 0} selected proxy configuration(s). Unbind active profiles first.`
        )}
        confirmLabel={t('删除', 'Delete')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={handleConfirmDelete}
      />

      <AppModal
        isOpen={Boolean(assignProxy)}
        onOpenChange={(next) => {
          if (!next) setAssignProxy(null);
        }}
        title={t('分配代理给环境', 'Assign proxy to profile')}
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onPress={() => setAssignProxy(null)}
              className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
            >
              {t('取消', 'Cancel')}
            </Button>
            <Button
              type="button"
              isDisabled={!assignEnvId}
              onPress={() => {
                void handleAssignSubmit();
              }}
              className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
            >
              {t('确认分配', 'Assign')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <p className="text-ui-xs text-ink-muted">
            {assignProxy ? formatProxyDisplayName(assignProxy, t) : ''}
          </p>
          <select
            value={assignEnvId}
            onChange={(event) => setAssignEnvId(event.target.value)}
            className="ui-input h-9 w-full px-3 text-ui"
          >
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </select>
        </div>
      </AppModal>

      <ContextMenu
        open={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        onClose={() => setContextMenu(null)}
        items={
          contextMenu
            ? [
                {
                  id: 'edit',
                  label: t('编辑代理', 'Edit proxy'),
                  onSelect: () => {
                    void handleOpenEdit(contextMenu.proxy);
                  },
                },
                {
                  id: 'logs',
                  label: t('查看运行日志', 'Inspect logs'),
                  onSelect: () => onInspectLogs(contextMenu.proxy.id),
                },
                ...(contextMenu.proxy.isBuiltin
                  ? []
                  : [
                      {
                        id: 'delete',
                        label: t('删除代理', 'Delete proxy'),
                        destructive: true,
                        onSelect: () => setDeleteTargets([contextMenu.proxy.id]),
                      },
                    ]),
              ]
            : []
        }
      />
    </div>
  );
}
