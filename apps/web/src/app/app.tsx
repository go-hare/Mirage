import { useEffect, useMemo, useState } from 'react';
import { Globe, Plus } from 'lucide-react';
import {
  resolveLogTarget,
  type WorkspaceSection,
  type WorkspaceSelection,
} from '@mirage/shared-util-domain';
import { environmentApi, isElectronAvailable } from '@mirage/shared-util-desktop';
import { I18nProvider, useI18n } from '@mirage/shared-util-i18n';
import {
  attachGlobalNotificationListener,
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { Button, EmptyState } from '@mirage/shared-ui';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import {
  EnvironmentsPage,
  ProfileDetailView,
  ProfileEditorModal,
  TrashPage,
} from '@mirage/environments-feature';
import { useLogStore } from '@mirage/logs-data-access';
import { ApplicationLogsPanel } from '@mirage/logs-feature';
import { useProxyStore } from '@mirage/proxies-data-access';
import {
  AddProxyOrSubscriptionModal,
  ManualNodesView,
  SubscriptionDetailView,
} from '@mirage/proxies-feature';
import { useSettingsStore } from '@mirage/settings-data-access';
import {
  InitialSetupDialog,
  SettingsPage,
  type SettingsTab,
} from '@mirage/settings-feature';
import { NavigationSidebar } from './navigation-sidebar';
import { TitleBar } from './title-bar';
import { ToastViewport } from './toast-viewport';

function selectionToSection(selection: WorkspaceSelection): WorkspaceSection {
  if (selection.kind === 'subscription' || selection.kind === 'standalone-proxies') {
    return 'proxies';
  }
  if (selection.kind === 'trash') return 'trash';
  if (selection.kind === 'settings') return 'settings';
  return 'environments';
}

function selectionsEqual(a: WorkspaceSelection, b: WorkspaceSelection): boolean {
  if (a.kind !== b.kind) return false;
  if ('id' in a && 'id' in b) return a.id === b.id;
  return true;
}

function AppShell() {
  const { locale, t } = useI18n();
  const ipcReady = isElectronAvailable();
  const showNotification = useNotificationStore((s) => s.showNotification);

  const [history, setHistory] = useState<{
    entries: WorkspaceSelection[];
    index: number;
  }>({ entries: [{ kind: 'batch-profiles' }], index: 0 });
  const [didAutoSelect, setDidAutoSelect] = useState(false);
  const selection = history.entries[history.index];
  const activeSection = selectionToSection(selection);

  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [createProfileOpen, setCreateProfileOpen] = useState(false);
  const [addSubscriptionOpen, setAddSubscriptionOpen] = useState(false);
  const [profileEditVersion, setProfileEditVersion] = useState(0);
  const [profileHealthVersion, setProfileHealthVersion] = useState(0);
  const [profileLaunchVersion, setProfileLaunchVersion] = useState(0);

  const settings = useSettingsStore((s) => s.settings);
  const settingsLoading = useSettingsStore((s) => s.loading);
  const themeMode = useSettingsStore((s) => s.themeMode);
  const kernelStatus = useSettingsStore((s) => s.kernelStatus);
  const setThemeMode = useSettingsStore((s) => s.setThemeMode);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const saveSettings = useSettingsStore((s) => s.saveSettings);
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  const environments = useEnvironmentStore((s) => s.environments);
  const envsLoading = useEnvironmentStore((s) => s.loading);
  const emptyGroups = useEnvironmentStore((s) => s.emptyGroups);
  const currentGroup = useEnvironmentStore((s) => s.currentGroup);
  const selectedEnvId = useEnvironmentStore((s) => s.selectedEnvId);
  const favoritesOnly = useEnvironmentStore((s) => s.favoritesOnly);
  const trashCount = useEnvironmentStore((s) => s.trashCount);
  const setSelectedEnvId = useEnvironmentStore((s) => s.setSelectedEnvId);
  const createEnvironment = useEnvironmentStore((s) => s.createEnvironment);
  const batchCreateEnvironments = useEnvironmentStore(
    (s) => s.batchCreateEnvironments
  );
  const launchEnvironment = useEnvironmentStore((s) => s.launchEnvironment);
  const updateEnvironment = useEnvironmentStore((s) => s.updateEnvironment);
  const closeEnvironment = useEnvironmentStore((s) => s.closeEnvironment);
  const cloneEnvironment = useEnvironmentStore((s) => s.cloneEnvironment);
  const deleteEnvironment = useEnvironmentStore((s) => s.deleteEnvironment);
  const refreshEnvironments = useEnvironmentStore((s) => s.refreshEnvironments);
  const refreshTrashCount = useEnvironmentStore((s) => s.refreshTrashCount);

  const proxies = useProxyStore((s) => s.proxies);
  const subscriptions = useProxyStore((s) => s.subscriptions);
  const refreshingSubscriptionIds = useProxyStore(
    (s) => s.refreshingSubscriptionIds
  );
  const coreInfo = useProxyStore((s) => s.coreInfo);
  const selectedProxyId = useProxyStore((s) => s.selectedProxyId);
  const loadProxies = useProxyStore((s) => s.loadProxies);
  const refreshSubscription = useProxyStore((s) => s.refreshSubscription);
  const removeSubscription = useProxyStore((s) => s.removeSubscription);

  const dockPreferences = useLogStore((s) => s.dockPreferences);
  const logDisplayMode = useLogStore((s) => s.displayMode);
  const logScope = useLogStore((s) => s.scope);
  const logEntries = useLogStore((s) => s.entries);
  const updateDock = useLogStore((s) => s.updateDock);
  const setLogScope = useLogStore((s) => s.setScope);
  const setLogActiveTab = useLogStore((s) => s.setActiveTab);

  const navigate = (next: WorkspaceSelection) => {
    if (next.kind === 'profile') {
      setSelectedEnvId(next.id);
    }
    setHistory((prev) => {
      if (selectionsEqual(prev.entries[prev.index], next)) return prev;
      const entries = [...prev.entries.slice(0, prev.index + 1), next];
      return { entries, index: entries.length - 1 };
    });
  };

  useEffect(() => {
    if (didAutoSelect || envsLoading) return;
    setDidAutoSelect(true);
    if (environments.length > 0 && selection.kind === 'batch-profiles') {
      const firstId = environments[0].id;
      setSelectedEnvId(firstId);
      setHistory({ entries: [{ kind: 'profile', id: firstId }], index: 0 });
    }
  }, [didAutoSelect, envsLoading, environments, selection.kind, setSelectedEnvId]);

  const modalGroups = useMemo(() => {
    const names = new Set<string>(['默认分组', ...emptyGroups]);
    for (const env of environments) {
      if (env.groupName && env.groupName !== '用户分组') {
        names.add(env.groupName);
      }
    }
    return Array.from(names);
  }, [environments, emptyGroups]);

  const activeProfile = useMemo(() => {
    if (selection.kind === 'profile') {
      return environments.find((env) => env.id === selection.id) || null;
    }
    return environments.find((env) => env.id === selectedEnvId) || null;
  }, [selection, environments, selectedEnvId]);

  const activeSubscription = useMemo(() => {
    if (selection.kind !== 'subscription') return null;
    return subscriptions.find((sub) => sub.id === selection.id) || null;
  }, [selection, subscriptions]);

  const hasFingerprintKernel = Boolean(
    kernelStatus?.activeKernelId &&
      kernelStatus.installedKernels.some(
        (item) => item.id === kernelStatus.activeKernelId
      )
  );

  const hasCamoufoxKernel = Boolean(
    kernelStatus?.activeCamoufoxId &&
      (kernelStatus.installedCamoufox ?? []).some(
        (item) => item.id === kernelStatus.activeCamoufoxId
      )
  );

  const logTarget = useMemo(
    () =>
      resolveLogTarget({
        section: activeSection,
        scope: logScope,
        selectedEnvironment: activeProfile,
        selectedProxyId,
        proxies,
        locale,
      }),
    [activeSection, logScope, activeProfile, selectedProxyId, proxies, locale]
  );

  const runningCount = useMemo(
    () => environments.filter((env) => env.isRunning).length,
    [environments]
  );

  const errorCount = useMemo(
    () => logEntries.filter((entry) => entry.level === 'error').length,
    [logEntries]
  );

  const logDock = dockPreferences[activeSection];

  const sectionTitle = useMemo(() => {
    if (selection.kind === 'profile' && activeProfile) {
      return activeProfile.name;
    }
    if (selection.kind === 'subscription' && activeSubscription) {
      return activeSubscription.name;
    }
    if (selection.kind === 'standalone-proxies') {
      return t('手动节点', 'Manual nodes');
    }
    if (selection.kind === 'trash') {
      return t('回收站', 'Trash');
    }
    if (selection.kind === 'settings') {
      return t('设置', 'Settings');
    }
    return 'Mirage';
  }, [selection.kind, activeProfile, activeSubscription, t]);

  const handleOpenProxyLogs = (proxyId: string) => {
    setLogScope(proxyId);
    setLogActiveTab('traffic');
    updateDock(activeSection, { open: true });
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-surface text-ink">
      <NavigationSidebar
        selection={selection}
        onSelect={navigate}
        collapsed={sidebarCollapsed}
        environments={environments}
        proxies={proxies}
        subscriptions={subscriptions}
        refreshingSubscriptionIds={refreshingSubscriptionIds}
        onNewProfile={() => setCreateProfileOpen(true)}
        onAddSubscription={() => setAddSubscriptionOpen(true)}
        onRefreshSubscription={(id) => {
          void refreshSubscription(id, { useGlobalProxy: true })
            .then((result) => {
              showNotification(
                'success',
                t(
                  `已同步 ${result.syncResult?.totalNodes ?? result.subscription.nodeCount} 个节点`,
                  `Synced ${result.syncResult?.totalNodes ?? result.subscription.nodeCount} nodes`
                )
              );
            })
            .catch(() => undefined);
        }}
        onDeleteSubscription={(id) => {
          void removeSubscription(id)
            .then(() => {
              if (selection.kind === 'subscription' && selection.id === id) {
                const first = environments[0];
                navigate(
                  first
                    ? { kind: 'profile', id: first.id }
                    : { kind: 'batch-profiles' }
                );
              }
              showNotification('info', t('订阅已删除', 'Subscription deleted'));
            })
            .catch(() => undefined);
        }}
        onLaunchProfile={(env) => {
          const prepareAndLaunch = async () => {
            if (!env.browserEngine || env.browserEngine === 'system-chrome') {
              await updateEnvironment(env.id, {
                browserEngine: 'fingerprint-chromium',
              });
            }
            await launchEnvironment(env.id);
          };
          void prepareAndLaunch()
            .then(() =>
              showNotification(
                'success',
                t(`已启动 ${env.name}`, `Launched ${env.name}`)
              )
            )
            .catch((error) =>
              showNotification('error', formatDesktopError(error, locale))
            );
        }}
        onFocusProfile={(env) => {
          void environmentApi.focusWindow(env.id).catch(() => undefined);
        }}
        onStopProfile={(env) => {
          void closeEnvironment(env.id)
            .then(() =>
              showNotification(
                'info',
                t(`已停止 ${env.name}`, `Stopped ${env.name}`)
              )
            )
            .catch((error) =>
              showNotification('error', formatDesktopError(error, locale))
            );
        }}
        onCloneProfile={(env) => {
          void cloneEnvironment(env.id)
            .then(() =>
              showNotification('success', t('已复制环境配置', 'Profile cloned'))
            )
            .catch((error) =>
              showNotification('error', formatDesktopError(error, locale))
            );
        }}
        onDeleteProfile={(env) => {
          void deleteEnvironment(env.id)
            .then(() => {
              if (selection.kind === 'profile' && selection.id === env.id) {
                const next = environments.find((item) => item.id !== env.id);
                navigate(
                  next
                    ? { kind: 'profile', id: next.id }
                    : { kind: 'batch-profiles' }
                );
              }
              showNotification('info', t('已移入回收站', 'Moved to Trash'));
            })
            .catch((error) =>
              showNotification('error', formatDesktopError(error, locale))
            );
        }}
      />

      <main className="ui-page-gradient flex min-w-0 flex-1 flex-col overflow-hidden">
        <TitleBar
          title={sectionTitle}
          themeMode={themeMode}
          onThemeModeChange={(mode) => {
            void setThemeMode(mode);
          }}
          locale={locale}
          onToggleLocale={() => {
            void setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN');
          }}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={() => setSidebarCollapsed((prev) => !prev)}
          runningCount={runningCount}
          trashCount={trashCount}
          logOpen={logDock.open}
          errorCount={errorCount}
          onToggleLog={() =>
            updateDock(activeSection, { open: !logDock.open })
          }
          onTileWindows={() => {
            void environmentApi.tileWindows({ mode: 'grid' });
          }}
          onProfileInspect={
            selection.kind === 'profile' && activeProfile
              ? () => setProfileHealthVersion((v) => v + 1)
              : undefined
          }
          onProfileEdit={
            selection.kind === 'profile' && activeProfile
              ? () => setProfileEditVersion((v) => v + 1)
              : undefined
          }
          onProfileClone={
            selection.kind === 'profile' && activeProfile
              ? () => {
                  void cloneEnvironment(activeProfile.id)
                    .then(() =>
                      showNotification(
                        'success',
                        t('已复制环境配置', 'Profile cloned')
                      )
                    )
                    .catch((error) =>
                      showNotification(
                        'error',
                        formatDesktopError(error, locale)
                      )
                    );
                }
              : undefined
          }
          onProfileLaunch={
            selection.kind === 'profile' && activeProfile
              ? () => setProfileLaunchVersion((v) => v + 1)
              : undefined
          }
          profileRunning={Boolean(activeProfile?.isRunning)}
          onOpenTrash={() => navigate({ kind: 'trash' })}
          onOpenSettings={() => {
            setSettingsTab('general');
            navigate({ kind: 'settings' });
          }}
        />

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {selection.kind === 'profile' && activeProfile ? (
            <ProfileDetailView
              environment={activeProfile}
              managedProxies={proxies}
              subscriptions={subscriptions}
              hasFingerprintKernel={hasFingerprintKernel}
              hasCamoufoxKernel={hasCamoufoxKernel}
              requireHealthCheckOnLaunch={
                settings.requireHealthCheckOnLaunch !== false
              }
              onInspectProxyLogs={handleOpenProxyLogs}
              onOpenSubscription={(subscriptionId) =>
                navigate({ kind: 'subscription', id: subscriptionId })
              }
              onNavigateComponents={() => {
                setSettingsTab('components');
                navigate({ kind: 'settings' });
              }}
              editRequestVersion={profileEditVersion}
              healthRequestVersion={profileHealthVersion}
              launchRequestVersion={profileLaunchVersion}
              onDeleted={() => {
                const next = environments.find(
                  (env) => env.id !== activeProfile.id
                );
                navigate(
                  next
                    ? { kind: 'profile', id: next.id }
                    : { kind: 'batch-profiles' }
                );
              }}
            />
          ) : selection.kind === 'subscription' && activeSubscription ? (
            <SubscriptionDetailView
              subscription={activeSubscription}
              proxies={proxies}
              environments={environments}
              onSelectProfile={(profileId) =>
                navigate({ kind: 'profile', id: profileId })
              }
              onInspectLogs={handleOpenProxyLogs}
              onDeleted={() => {
                const first = environments[0];
                navigate(
                  first
                    ? { kind: 'profile', id: first.id }
                    : { kind: 'batch-profiles' }
                );
              }}
            />
          ) : selection.kind === 'standalone-proxies' ? (
            <ManualNodesView
              proxies={proxies}
              environments={environments}
              onSelectProfile={(profileId) =>
                navigate({ kind: 'profile', id: profileId })
              }
              onAddProxy={() => setAddSubscriptionOpen(true)}
              onInspectLogs={handleOpenProxyLogs}
            />
          ) : selection.kind === 'trash' ? (
            <TrashPage />
          ) : selection.kind === 'settings' ? (
            <SettingsPage
              activeTab={settingsTab}
              onTabChange={setSettingsTab}
              onDataRestored={() => {
                void loadSettings();
                void refreshEnvironments();
                void loadProxies(true);
                void refreshTrashCount();
              }}
            />
          ) : environments.length === 0 && !envsLoading ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState
                icon={<Globe className="h-6 w-6" />}
                title={t('还没有环境', 'No profiles yet')}
                description={t(
                  '每个环境有独立的 Cookie、存储、指纹种子和代理，在自己的窗口里运行。',
                  'Each profile has isolated cookies, storage, fingerprint seed, and proxy in its own window.'
                )}
                action={
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      onPress={() => setCreateProfileOpen(true)}
                      className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-[#2563EB] px-5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8]"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{t('新建环境…', 'New profile…')}</span>
                    </Button>
                  </div>
                }
              />
            </div>
          ) : (
            <EnvironmentsPage
              environments={environments}
              allGroups={modalGroups}
              currentGroup={currentGroup}
              favoritesOnly={favoritesOnly}
              managedProxies={proxies}
              loading={envsLoading}
              hasFingerprintKernel={hasFingerprintKernel}
              requireHealthCheckOnLaunch={
                settings.requireHealthCheckOnLaunch !== false
              }
              overlayDetails={false}
              onInspectProxyLogs={handleOpenProxyLogs}
              onNavigateComponents={() => {
                setSettingsTab('components');
                navigate({ kind: 'settings' });
              }}
              onNavigateProxies={() =>
                navigate({ kind: 'standalone-proxies' })
              }
            />
          )}
        </div>

        <ApplicationLogsPanel
          open={logDock.open}
          height={logDock.height}
          onHeightChange={(height) => updateDock(activeSection, { height })}
          onClose={() => updateDock(activeSection, { open: false })}
          proxies={proxies}
          target={logTarget}
        />
      </main>

      <ProfileEditorModal
        open={createProfileOpen}
        original={null}
        managedProxies={proxies}
        subscriptions={subscriptions}
        hasFingerprintKernel={hasFingerprintKernel}
        hasCamoufoxKernel={hasCamoufoxKernel}
        onClose={() => setCreateProfileOpen(false)}
        onSave={async (payload) => {
          try {
            const created = await createEnvironment(
              payload.name,
              payload.groupName,
              payload.notes,
              {
                mode: payload.mode,
                browserEngine: payload.browserEngine,
                proxyId: payload.proxyId,
                proxyLabel: payload.proxyLabel,
                language: payload.language,
                timezone: payload.timezone,
                followProxyLanguage: payload.followProxyLanguage,
                followProxyTimezone: payload.followProxyTimezone,
                startupUrl: payload.startupUrl,
                tags: payload.tags,
                fingerprintConfig: payload.fingerprintConfig,
              }
            );
            navigate({ kind: 'profile', id: created.id });
            showNotification(
              'success',
              t(`已创建环境「${created.name}」`, `Created "${created.name}"`)
            );
          } catch (error) {
            showNotification('error', formatDesktopError(error, locale));
            throw error;
          }
        }}
        onCreateBatch={async (payload) => {
          try {
            const created = await batchCreateEnvironments(payload);
            if (created[0]) {
              navigate({ kind: 'profile', id: created[0].id });
            }
            showNotification(
              'success',
              t(`已创建 ${created.length} 个环境`, `Created ${created.length} profiles`)
            );
          } catch (error) {
            showNotification('error', formatDesktopError(error, locale));
            throw error;
          }
        }}
      />

      <AddProxyOrSubscriptionModal
        open={addSubscriptionOpen}
        onClose={() => setAddSubscriptionOpen(false)}
        onSubscriptionCreated={(sub) =>
          navigate({ kind: 'subscription', id: sub.id })
        }
        onProxyCreated={() => {
          navigate({ kind: 'standalone-proxies' });
        }}
      />

      <InitialSetupDialog
        open={
          ipcReady &&
          !settingsLoading &&
          Boolean(kernelStatus) &&
          settings.initialSetupCompleted === false
        }
        dataDirectory={settings.dataPath}
        singboxReady={Boolean(coreInfo?.available)}
        fingerprintReady={hasFingerprintKernel}
        onOpenComponents={() => {
          setSettingsTab('components');
          navigate({ kind: 'settings' });
        }}
        onComplete={async () => {
          await saveSettings({ ...settings, initialSetupCompleted: true });
        }}
      />

      <ToastViewport
        bottomOffsetPx={
          16 +
          (logDock.open && logDisplayMode === 'dock' ? logDock.height + 8 : 0)
        }
      />
    </div>
  );
}

export function App() {
  const locale = useSettingsStore((s) => s.locale);
  const setLocale = useSettingsStore((s) => s.setLocale);

  useEffect(() => {
    const settingsState = useSettingsStore.getState();
    const envState = useEnvironmentStore.getState();
    const proxyState = useProxyStore.getState();

    void settingsState.loadSettings();
    void settingsState.loadAppInfo();
    void settingsState.loadKernelStatus();
    void settingsState.loadAutomationStatus();
    void envState.loadEnvironments();
    void envState.loadEmptyGroups();
    void envState.refreshTrashCount();
    void proxyState.loadProxies();
    void proxyState.loadCoreInfo();

    const detachNotifications = attachGlobalNotificationListener();
    const detachSettings = settingsState.subscribeDesktopEvents();
    const detachEnvs = envState.subscribeDesktopEvents();
    const detachProxies = proxyState.subscribeDesktopEvents();

    return () => {
      detachNotifications();
      detachSettings();
      detachEnvs();
      detachProxies();
    };
  }, []);

  return (
    <I18nProvider value={{ locale, setLocale }}>
      <AppShell />
    </I18nProvider>
  );
}
