import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightCircle,
  Bot,
  CheckCircle2,
  Copy,
  Edit3,
  Eraser,
  ExternalLink,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  ChromeEnvironment,
  EnvironmentHealthReport,
  EnvironmentStorageStats,
  FingerprintConfig,
  FingerprintSpoofingOptions,
  LaunchConsistencyReport,
  ManagedProxy,
  ProxySubscription,
} from '@mirage/shared-util-domain';
import { environmentApi, proxyApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import {
  Button,
  ConfirmDialog,
  ProfileAvatar,
  cn,
} from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';
import { matchDevicePreset } from './device-presets';
import {
  EnvironmentHealthDialog,
  LaunchGuardDialog,
} from './environment-dialogs';
import { ProfileEditorModal } from './profile-editor-modal';

export interface ProfileDetailViewProps {
  readonly environment: ChromeEnvironment;
  readonly managedProxies: readonly ManagedProxy[];
  readonly subscriptions: readonly ProxySubscription[];
  readonly hasFingerprintKernel: boolean;
  readonly hasCamoufoxKernel?: boolean;
  readonly requireHealthCheckOnLaunch: boolean;
  readonly onInspectProxyLogs: (proxyId: string) => void;
  readonly onOpenSubscription?: (subscriptionId: string) => void;
  readonly onNavigateComponents?: () => void;
  readonly onDeleted?: () => void;
  readonly editRequestVersion?: number;
  readonly healthRequestVersion?: number;
  readonly launchRequestVersion?: number;
}

type SpoofingKey = keyof FingerprintSpoofingOptions;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTimezoneWithOffset(tz: string, locale: string): string {
  const trimmed = tz.trim();
  if (!trimmed) return tz;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: trimmed,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    const rawOffset = parts.find((part) => part.type === 'timeZoneName')?.value;
    if (!rawOffset) return trimmed;
    const utcOffset =
      rawOffset === 'GMT' ? 'UTC+0' : rawOffset.replace(/^GMT/, 'UTC');
    return locale === 'zh-CN'
      ? `${trimmed}（${utcOffset}）`
      : `${trimmed} (${utcOffset})`;
  } catch {
    return trimmed;
  }
}

export function ProfileDetailView({
  environment,
  managedProxies,
  subscriptions,
  hasFingerprintKernel,
  hasCamoufoxKernel = false,
  requireHealthCheckOnLaunch,
  onInspectProxyLogs,
  onOpenSubscription,
  onNavigateComponents,
  onDeleted,
  editRequestVersion = 0,
  healthRequestVersion = 0,
  launchRequestVersion = 0,
}: ProfileDetailViewProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const launchEnvironment = useEnvironmentStore((s) => s.launchEnvironment);
  const closeEnvironment = useEnvironmentStore((s) => s.closeEnvironment);
  const cloneEnvironment = useEnvironmentStore((s) => s.cloneEnvironment);
  const deleteEnvironment = useEnvironmentStore((s) => s.deleteEnvironment);
  const updateEnvironment = useEnvironmentStore((s) => s.updateEnvironment);
  const regenerateFingerprint = useEnvironmentStore(
    (s) => s.regenerateFingerprint
  );
  const refreshEnvironments = useEnvironmentStore((s) => s.refreshEnvironments);

  const [busyAction, setBusyAction] = useState('');
  const [checkingExit, setCheckingExit] = useState(false);
  const [storageStats, setStorageStats] =
    useState<EnvironmentStorageStats | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [healthState, setHealthState] = useState<{
    report: EnvironmentHealthReport | null;
    mode: 'inspect' | 'launch';
  } | null>(null);
  const [guardReport, setGuardReport] =
    useState<LaunchConsistencyReport | null>(null);

  const isEphemeral = environment.mode === 'ephemeral';
  const isCamoufox = environment.browserEngine === 'camoufox';
  const showEngineRow = Boolean(hasCamoufoxKernel) || isCamoufox;
  const engineSpoofingActive = isCamoufox
    ? Boolean(hasCamoufoxKernel)
    : hasFingerprintKernel;

  const boundProxy = useMemo(
    () => managedProxies.find((p) => p.id === environment.proxyId) || null,
    [managedProxies, environment.proxyId]
  );

  const boundSubscription = useMemo(
    () =>
      boundProxy?.subscriptionId
        ? subscriptions.find((s) => s.id === boundProxy.subscriptionId) || null
        : null,
    [boundProxy?.subscriptionId, subscriptions]
  );

  const isProxied = Boolean(boundProxy && !boundProxy.isBuiltin);

  useEffect(() => {
    if (editRequestVersion > 0) {
      setEditOpen(true);
    }
  }, [editRequestVersion]);

  useEffect(() => {
    if (healthRequestVersion > 0) {
      void handleInspectHealth();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [healthRequestVersion]);

  const lastLaunchRequestRef = useRef(launchRequestVersion);

  useEffect(() => {
    if (launchRequestVersion === lastLaunchRequestRef.current) return;
    lastLaunchRequestRef.current = launchRequestVersion;
    if (!environment.isRunning) {
      void handleLaunch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchRequestVersion]);

  useEffect(() => {
    let cancelled = false;
    setStorageStats(null);
    if (isEphemeral || !environmentApi.isAvailable()) return;
    void environmentApi
      .getStorageStats(environment.id)
      .then((stats) => {
        if (!cancelled) setStorageStats(stats);
      })
      .catch(() => {
        if (!cancelled) setStorageStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [environment.id, isEphemeral]);

  const performLaunch = async () => {
    setBusyAction('launch');
    try {
      await launchEnvironment(environment.id);
      showNotification(
        'success',
        t(`已启动 ${environment.name}`, `Launched ${environment.name}`)
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusyAction('');
    }
  };

  const handleLaunch = async () => {
    setBusyAction('launch');
    try {
      if (
        !environment.browserEngine ||
        environment.browserEngine === 'system-chrome'
      ) {
        await updateEnvironment(environment.id, {
          browserEngine: 'fingerprint-chromium',
        });
      }
      const check = await environmentApi.checkLaunchConsistency(environment.id);
      if (check && !check.ok && check.issues.length > 0) {
        setGuardReport(check);
        return;
      }
      if (requireHealthCheckOnLaunch) {
        const report = await environmentApi.inspectHealth(environment.id);
        if (report && report.overall !== 'pass') {
          setHealthState({ report, mode: 'launch' });
          return;
        }
      }
      await launchEnvironment(environment.id);
      showNotification(
        'success',
        t(`已启动 ${environment.name}`, `Launched ${environment.name}`)
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusyAction('');
    }
  };

  const handleStop = async () => {
    setBusyAction('stop');
    try {
      await closeEnvironment(environment.id);
      showNotification(
        'info',
        t(`已停止 ${environment.name}`, `Stopped ${environment.name}`)
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusyAction('');
    }
  };

  const handleFocus = async () => {
    try {
      await environmentApi.focusWindow(environment.id);
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleClone = async () => {
    setBusyAction('clone');
    try {
      await cloneEnvironment(environment.id);
      showNotification('success', t('已复制环境配置', 'Profile cloned'));
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusyAction('');
    }
  };

  const handleInspectHealth = async () => {
    setHealthState({ report: null, mode: 'inspect' });
    try {
      const report = await environmentApi.inspectHealth(environment.id);
      setHealthState({ report, mode: 'inspect' });
    } catch (error) {
      setHealthState(null);
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleCheckExit = async () => {
    if (!boundProxy) return;
    setCheckingExit(true);
    try {
      await proxyApi.refreshExitInfo(boundProxy.id);
      await refreshEnvironments();
      showNotification('success', t('出口检测完成', 'Exit check finished'));
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setCheckingExit(false);
    }
  };

  const handleToggleSpoofing = async (key: SpoofingKey) => {
    if (!environment.fingerprintConfig) return;
    if (environment.isRunning) {
      showNotification(
        'warning',
        t(
          '请先停止浏览器再修改隐私防护',
          'Stop the profile before changing privacy shields'
        )
      );
      return;
    }
    const current = environment.fingerprintConfig;
    const nextConfig: FingerprintConfig = {
      ...current,
      spoofing: {
        ...current.spoofing,
        [key]: !current.spoofing[key],
      },
    };
    try {
      await updateEnvironment(environment.id, {
        fingerprintConfig: nextConfig,
      });
      await refreshEnvironments();
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleRegenerateFingerprint = async () => {
    if (environment.isRunning) {
      showNotification(
        'warning',
        t(
          '请先停止浏览器再重置种子',
          'Stop the profile before regenerating seed'
        )
      );
      return;
    }
    try {
      await regenerateFingerprint(environment.id);
      showNotification('success', t('指纹种子已更新', 'Fingerprint seed updated'));
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handlePurgeData = async () => {
    try {
      const result = await environmentApi.purgeData(environment.id);
      setStorageStats({ exists: false, totalBytes: 0, cacheBytes: 0 });
      setPurgeOpen(false);
      showNotification(
        'success',
        t(
          `已彻底清理沙盒数据（释放 ${formatBytes(result.freedBytes)}）`,
          `Cleared sandbox data (${formatBytes(result.freedBytes)} freed)`
        )
      );
    } catch (error) {
      setPurgeOpen(false);
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleOpenDataDir = async () => {
    try {
      await environmentApi.openDataDir(environment.id);
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const fp = environment.fingerprintConfig;
  const matchedPreset = matchDevicePreset(fp);

  const languageDisplay =
    environment.followProxyLanguage === true ||
    environment.language?.toLowerCase() === 'auto'
      ? t('跟随代理（按出口 IP 自动匹配）', 'Follow proxy (match exit IP)')
      : environment.language || t('跟随系统', 'System default');

  const timezoneDisplay =
    environment.followProxyTimezone === true ||
    (environment.followProxyTimezone === undefined &&
      !environment.timezone &&
      isProxied)
      ? t('跟随代理（按出口 IP 自动匹配）', 'Follow proxy (match exit IP)')
      : environment.timezone
        ? formatTimezoneWithOffset(environment.timezone, locale)
        : t('跟随系统', 'System default');

  const spoofingRows: readonly {
    readonly key: SpoofingKey;
    readonly titleZh: string;
    readonly titleEn: string;
    readonly detailZh: string;
    readonly detailEn: string;
  }[] = [
    {
      key: 'canvas',
      titleZh: 'Canvas 指纹防护',
      titleEn: 'Canvas fingerprint shield',
      detailZh: '对 Canvas 2D 像素读回按 32-bit 种子在引擎层确定性加噪',
      detailEn: 'Deterministic engine-level noise on Canvas 2D readback',
    },
    {
      key: 'audio',
      titleZh: 'Audio 音频指纹防护',
      titleEn: 'Audio fingerprint shield',
      detailZh: '对 Web Audio 采样输出按种子确定性加噪，抵御音频指纹追踪',
      detailEn: 'Deterministic noise on Web Audio buffer sampling',
    },
    {
      key: 'font',
      titleZh: '字体指纹防护',
      titleEn: 'Font fingerprint shield',
      detailZh: '引擎层稳定字体度量与可用字体集合，减少宿主机字体特征暴露',
      detailEn: 'Stabilizes font metrics and visible font enumeration',
    },
    {
      key: 'clientrects',
      titleZh: 'ClientRects 几何防护',
      titleEn: 'ClientRects geometry shield',
      detailZh: '对 DOM 边界框与布局度量按种子微调，防止渲染指纹关联',
      detailEn: 'Deterministic micro-variance on DOM client rect metrics',
    },
    {
      key: 'gpu',
      titleZh: 'WebGL 与 GPU 硬件防护',
      titleEn: 'WebGL and GPU shield',
      detailZh: '稳定 WebGL 渲染器与显卡参数特征，避免暴露宿主机真实 GPU',
      detailEn: 'Masks real host GPU strings and WebGL parameter signatures',
    },
  ];

  const createdDisplay = (() => {
    const parsed = new Date(environment.createdAt);
    if (Number.isNaN(parsed.getTime())) return environment.createdAt;
    return parsed.toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  })();

  return (
    <div className="ui-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-6">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-8">
        <section className="rounded-[14px] border border-line bg-surface p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <ProfileAvatar
                id={environment.id}
                name={environment.name}
                size="lg"
                className="h-14 w-14 rounded-[14px] text-[24px]"
              />
              <div className="min-w-0">
                <h2 className="truncate text-[20px] font-semibold tracking-tight text-ink">
                  {environment.name}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                      isEphemeral
                        ? 'bg-orange-500/15 text-orange-600 dark:text-orange-300'
                        : 'bg-[#2563EB]/12 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#60A5FA]'
                    )}
                  >
                    {isEphemeral ? t('临时', 'Ephemeral') : t('持久', 'Persistent')}
                  </span>
                  {environment.isRunning ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        {t('运行中', 'Running')}
                      </span>
                      {(environment.activeCdpSessions ?? 0) > 0 ? (
                        <span
                          title={t('AI 正在操控此环境', 'Controlled by an AI agent')}
                          className="inline-flex items-center gap-1 rounded-full bg-violet-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-400/20 dark:text-violet-300"
                        >
                          <Bot className="h-3 w-3" />
                          <span>{t('AI 操控中', 'AI controlled')}</span>
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-[12px] text-ink-muted">
                      {t('未运行', 'Stopped')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {environment.isRunning ? (
                <>
                  <Button
                    type="button"
                    onPress={() => {
                      void handleFocus();
                    }}
                    className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#2563EB] px-5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8]"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>{t('切换到窗口', 'Switch to window')}</span>
                  </Button>
                  <button
                    type="button"
                    disabled={busyAction === 'stop'}
                    onClick={() => {
                      void handleStop();
                    }}
                    className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-rose-500/20 bg-rose-500/8 px-4 text-[13px] font-semibold text-rose-600 transition-colors hover:border-rose-500/35 hover:bg-rose-500/14 active:bg-rose-500/20 disabled:opacity-50 dark:border-rose-400/25 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/22"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>
                      {busyAction === 'stop'
                        ? t('正在停止…', 'Stopping…')
                        : t('结束运行', 'Stop')}
                    </span>
                  </button>
                </>
              ) : (
                <Button
                  type="button"
                  isDisabled={busyAction === 'launch'}
                  onPress={() => {
                    void handleLaunch();
                  }}
                  className="inline-flex h-10 min-w-[156px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#2563EB] px-6 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>
                    {busyAction === 'launch'
                      ? t('正在启动…', 'Launching…')
                      : t('启动浏览器', 'Launch browser')}
                  </span>
                </Button>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-surface-muted/85 px-3 text-[12px] font-medium text-ink transition-colors hover:bg-surface-muted"
              >
                <Edit3 className="h-3 w-3" />
                <span>{t('编辑…', 'Edit…')}</span>
              </button>
              <button
                type="button"
                disabled={busyAction === 'clone'}
                onClick={() => {
                  void handleClone();
                }}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-surface-muted/85 px-3 text-[12px] font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-50"
              >
                <Copy className="h-3 w-3" />
                <span>{t('复制环境', 'Clone')}</span>
              </button>
              <button
                type="button"
                disabled={isEphemeral || environment.isRunning}
                onClick={() => setPurgeOpen(true)}
                title={
                  isEphemeral
                    ? t(
                        '临时环境不在磁盘上保存网站数据',
                        'Ephemeral profiles do not store data on disk'
                      )
                    : undefined
                }
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-surface-muted/85 px-3 text-[12px] font-medium text-ink transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Eraser className="h-3 w-3" />
                <span>{t('清理沙盒数据…', 'Purge data…')}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={environment.isRunning}
              onClick={() => setDeleteOpen(true)}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-surface-muted/85 px-3 text-[12px] font-medium text-danger transition-colors hover:bg-danger-bg disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Trash2 className="h-3 w-3" />
              <span>{t('删除…', 'Delete…')}</span>
            </button>
          </div>
        </section>

        <GroupedSection title={t('网络', 'Network')}>
          <div className="flex items-start justify-between gap-4 px-4 py-3 text-[12.5px]">
            <span className="shrink-0 font-medium text-ink-secondary">
              {t('出站', 'Outbound')}
            </span>
            <div className="min-w-0 text-right">
              {isProxied && boundProxy ? (
                <>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <span className="font-medium text-ink">
                      {boundProxy.name} ({boundProxy.protocol.toUpperCase()})
                    </span>
                    <button
                      type="button"
                      disabled={checkingExit}
                      onClick={() => {
                        void handleCheckExit();
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[#2563EB] hover:underline disabled:opacity-50 dark:text-[#60A5FA]"
                    >
                      <Activity
                        className={cn(
                          'h-3 w-3',
                          checkingExit && 'animate-spin'
                        )}
                      />
                      <span>{t('测速', 'Probe')}</span>
                    </button>
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-ink-muted">
                    {boundSubscription && onOpenSubscription ? (
                      <>
                        {t('订阅「', 'Subscription "')}
                        <button
                          type="button"
                          onClick={() => onOpenSubscription(boundSubscription.id)}
                          className="cursor-pointer font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                        >
                          {boundSubscription.name}
                        </button>
                        {t('」· ', '" · ')}
                      </>
                    ) : null}
                    <span className="font-mono">
                      {boundProxy.host}:{boundProxy.port}
                    </span>
                    {t(' · 经 sing-box 转本地代理', ' · via sing-box')}
                    {boundProxy.exitInfo?.ip
                      ? ` · ${boundProxy.exitInfo.ip}${boundProxy.exitInfo.latencyMs ? ` (${boundProxy.exitInfo.latencyMs}ms)` : ''}`
                      : ''}
                  </div>
                  {boundProxy.subscriptionNodeMissing ? (
                    <div className="mt-1.5 inline-flex items-center gap-1 rounded-chip bg-amber-500/12 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3 w-3" />
                      <span>
                        {t(
                          '该节点已从订阅移除，请编辑切换节点',
                          'Node missing from subscription; click Edit to switch'
                        )}
                      </span>
                    </div>
                  ) : null}
                </>
              ) : (
                <span className="text-ink">
                  {t('直连（不经过代理）', 'Direct (no proxy)')}
                </span>
              )}
            </div>
          </div>
        </GroupedSection>

        <GroupedSection title={t('区域与语言', 'Region and language')}>
          <RightAlignedRow label={t('语言', 'Language')}>
            <span className="text-ink">{languageDisplay}</span>
          </RightAlignedRow>
          <RightAlignedRow label={t('时区', 'Timezone')}>
            <span className="text-ink">{timezoneDisplay}</span>
          </RightAlignedRow>
        </GroupedSection>

        <GroupedSection
          title={t('机型模拟', 'Device simulation')}
          footer={
            isCamoufox
              ? t(
                  'Camoufox (Firefox) 由 C++ 引擎层自动保持指纹与环境一致性，启动时经 CAMOU_CONFIG 同步时区、语言与窗口尺寸。',
                  'Camoufox (Firefox) maintains native C++ fingerprint coherence and syncs timezone, language, and window size via CAMOU_CONFIG.'
                )
              : t(
                  '平台、核心数、视口尺寸与抗指纹噪声由 32-bit 种子在 Fingerprint Chromium 引擎层确定性生成，并跨重启保持一致。',
                  'Platform, CPU cores, viewport, and anti-fingerprint noise derive deterministically from a 32-bit seed in Fingerprint Chromium and stay consistent across restarts.'
                )
          }
        >
          {showEngineRow ? (
            <RightAlignedRow label={t('浏览器内核', 'Engine')}>
              <span className="text-ink">
                {isCamoufox ? 'Camoufox (Firefox)' : 'Fingerprint Chromium'}
              </span>
            </RightAlignedRow>
          ) : null}
          {fp ? (
            <>
              <RightAlignedRow label={t('机型', 'Preset')}>
                <span className="text-ink">
                  {matchedPreset
                    ? t(matchedPreset.labelZh, matchedPreset.labelEn)
                    : t('自动生成（跟随系统平台）', 'Auto-generated (host platform)')}
                </span>
              </RightAlignedRow>
              <RightAlignedRow label={t('网页看到的', 'Web visible')}>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="text-ink">
                    {fp.platform} {fp.platformVersion} · {fp.brand} ·{' '}
                    {fp.hardwareConcurrency} {t('核', 'cores')} ·{' '}
                    {fp.windowSize.width} × {fp.windowSize.height}
                  </span>
                  <button
                    type="button"
                    disabled={environment.isRunning}
                    onClick={() => {
                      void handleRegenerateFingerprint();
                    }}
                    className="cursor-pointer text-[11.5px] font-medium text-[#2563EB] hover:underline disabled:opacity-40 dark:text-[#60A5FA]"
                  >
                    {t('重置种子', 'New seed')}
                  </button>
                </div>
              </RightAlignedRow>
            </>
          ) : (
            <RightAlignedRow label={t('机型', 'Preset')}>
              <span className="text-ink">
                {t('跟随系统（默认）', 'System default')}
              </span>
            </RightAlignedRow>
          )}
        </GroupedSection>

        <GroupedSection
          title={t('隐私与指纹保护', 'Privacy and fingerprint protection')}
          footer={t(
            '点击右侧开关状态可切换单项设置，修改在下次启动时生效。',
            'Click a shield status badge to toggle it before the next launch.'
          )}
        >
          {!engineSpoofingActive ? (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-500/8 px-4 py-2.5 text-[11.5px] text-amber-800 dark:text-amber-300">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isCamoufox
                    ? t(
                        '尚未安装 Camoufox 内核，请前往组件页下载安装。',
                        'Camoufox kernel is not installed; download it in Components.'
                      )
                    : t(
                        '尚未安装 Fingerprint Chromium 内核，以下 5 项 C++ 抗指纹护盾暂未生效。',
                        'Fingerprint Chromium kernel is not installed; the 5 C++ shields below are inactive.'
                      )}
                </span>
              </div>
              {onNavigateComponents ? (
                <button
                  type="button"
                  onClick={onNavigateComponents}
                  className="cursor-pointer font-semibold underline hover:opacity-80"
                >
                  {t('前往安装内核 →', 'Install kernel →')}
                </button>
              ) : null}
            </div>
          ) : null}

          {spoofingRows.map((row) => {
            const prefEnabled = Boolean(fp?.spoofing[row.key]);
            const isEffective = prefEnabled && engineSpoofingActive;
            const isPendingKernel = prefEnabled && !engineSpoofingActive;
            return (
              <div
                key={row.key}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-ink">
                    {t(row.titleZh, row.titleEn)}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
                    {t(row.detailZh, row.detailEn)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!fp || environment.isRunning}
                  aria-label={t(row.titleZh, row.titleEn)}
                  aria-pressed={prefEnabled}
                  onClick={() => {
                    void handleToggleSpoofing(row.key);
                  }}
                  className={cn(
                    'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-chip px-2 py-1 text-[12px] font-medium transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60',
                    isEffective
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isPendingKernel
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-ink-muted'
                  )}
                >
                  {isEffective ? (
                    <CheckCircle2 className="h-4 w-4 fill-emerald-500 text-white dark:text-surface" />
                  ) : null}
                  <span>
                    {isEffective
                      ? t('开启', 'On')
                      : isPendingKernel
                        ? t('需隐私内核', 'Needs kernel')
                        : t('关闭', 'Off')}
                  </span>
                </button>
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">
                {t('WebRTC 防泄露保护', 'WebRTC leak protection')}
              </div>
              <div className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
                {t(
                  '禁用非代理 UDP 通道，防止 WebRTC 绕过代理泄露真实 IP（绑定代理时强制开启）',
                  'Blocks non-proxied UDP candidates whenever a proxy is bound'
                )}
              </div>
            </div>
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 px-2 text-[12px] font-medium',
                isProxied
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-ink-muted'
              )}
            >
              {isProxied ? (
                <CheckCircle2 className="h-4 w-4 fill-emerald-500 text-white dark:text-surface" />
              ) : null}
              <span>{isProxied ? t('开启', 'On') : t('关闭', 'Off')}</span>
            </span>
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">
                {t('引擎层时区与语言同步', 'Engine timezone and language sync')}
              </div>
              <div className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
                {t(
                  '启动前预解析出口 IP 并同步主线程与 Worker 内的时区和 Accept-Language',
                  'Resolves exit IP before boot and aligns timezone and Accept-Language across workers'
                )}
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 px-2 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 fill-emerald-500 text-white dark:text-surface" />
              <span>{t('开启', 'On')}</span>
            </span>
          </div>
        </GroupedSection>

        <GroupedSection title={t('沙盒', 'Sandbox')}>
          <div className="flex items-center justify-between gap-4 px-4 py-3 text-[12.5px]">
            <span className="shrink-0 font-medium text-ink-secondary">
              {t('模式', 'Mode')}
            </span>
            <div className="text-right">
              <div className="font-medium text-ink">
                {isEphemeral ? t('临时', 'Ephemeral') : t('持久', 'Persistent')}
              </div>
              <div className="mt-0.5 text-[11px] text-ink-muted">
                {isEphemeral
                  ? t(
                      '数据只在临时目录中，关闭浏览器即自动清空',
                      'Data lives in a temp directory and is wiped when closed'
                    )
                  : t(
                      'Cookie、登录状态和缓存保存在磁盘，下次启动还在',
                      'Cookies, logins, and cache persist on disk across launches'
                    )}
              </div>
            </div>
          </div>

          {!isEphemeral ? (
            <div className="flex items-center justify-between gap-4 px-4 py-3 text-[12.5px]">
              <span className="shrink-0 font-medium text-ink-secondary">
                {t('网站数据', 'Website data')}
              </span>
              <button
                type="button"
                onClick={() => {
                  void handleOpenDataDir();
                }}
                className="group inline-flex min-w-0 cursor-pointer items-center gap-2 text-right text-ink-muted hover:text-ink"
              >
                <span className="truncate font-mono text-[11.5px]">
                  {environment.dataDir}
                  {storageStats
                    ? ` (${formatBytes(storageStats.totalBytes)})`
                    : ''}
                </span>
                <ArrowRightCircle className="h-4 w-4 shrink-0 text-ink-subtle transition-colors group-hover:text-ink" />
              </button>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-4 px-4 py-3 text-[12.5px]">
            <span className="shrink-0 font-medium text-ink-secondary">
              {t('运行日志', 'Runtime logs')}
            </span>
            <button
              type="button"
              onClick={() => {
                if (boundProxy) onInspectProxyLogs(boundProxy.id);
              }}
              disabled={!boundProxy}
              className="group inline-flex cursor-pointer items-center gap-2 text-[12px] text-ink-muted hover:text-ink disabled:cursor-default disabled:opacity-60"
            >
              <span>
                {boundProxy
                  ? t('查看代理与运行日志', 'View proxy and runtime logs')
                  : t('未绑定代理节点', 'No proxy bound')}
              </span>
              {boundProxy ? (
                <ArrowRightCircle className="h-4 w-4 shrink-0 text-ink-subtle transition-colors group-hover:text-ink" />
              ) : null}
            </button>
          </div>
        </GroupedSection>

        <GroupedSection title={t('其他', 'Other')}>
          <RightAlignedRow label={t('起始网址', 'Startup URL')}>
            {environment.startupUrl ? (
              <span className="truncate font-mono text-ink">
                {environment.startupUrl}
              </span>
            ) : (
              <span className="text-ink-muted">
                {t('空白页，启动后在地址栏输入', 'Blank page')}
              </span>
            )}
          </RightAlignedRow>
          {environment.notes ? (
            <RightAlignedRow label={t('备注', 'Notes')}>
              <span className="text-ink">{environment.notes}</span>
            </RightAlignedRow>
          ) : null}
          <RightAlignedRow label={t('创建时间', 'Created')}>
            <span className="text-ink">{createdDisplay}</span>
          </RightAlignedRow>
          <RightAlignedRow label={t('环境 ID', 'Profile ID')}>
            <span className="truncate font-mono text-[11px] text-ink-muted">
              {environment.id}
            </span>
          </RightAlignedRow>
        </GroupedSection>
      </div>

      <ProfileEditorModal
        open={editOpen}
        original={environment}
        managedProxies={managedProxies}
        subscriptions={subscriptions}
        hasFingerprintKernel={hasFingerprintKernel}
        hasCamoufoxKernel={hasCamoufoxKernel}
        onClose={() => setEditOpen(false)}
        onSave={async (payload) => {
          await updateEnvironment(environment.id, {
            name: payload.name,
            groupName: payload.groupName,
            notes: payload.notes,
            browserEngine: payload.browserEngine,
            ...(!environment.isRunning
              ? {
                  proxyId: payload.proxyId,
                  proxyLabel: payload.proxyLabel,
                  fingerprintConfig: payload.fingerprintConfig as
                    | FingerprintConfig
                    | undefined,
                }
              : {}),
            language: payload.language,
            timezone: payload.timezone,
            followProxyLanguage: payload.followProxyLanguage,
            followProxyTimezone: payload.followProxyTimezone,
            startupUrl: payload.startupUrl,
            tags: payload.tags,
          });
          await refreshEnvironments();
          showNotification('success', t('环境配置已保存', 'Profile saved'));
        }}
      />

      <ConfirmDialog
        isOpen={purgeOpen}
        onOpenChange={setPurgeOpen}
        title={t('清理沙盒数据', 'Purge sandbox data')}
        description={t(
          `彻底删除「${environment.name}」的 Cookie、登录状态、本地存储与缓存文件（保留环境配置）。此操作不能撤销。`,
          `Erase all cookies, logins, storage, and cache for "${environment.name}" while keeping the profile settings. This cannot be undone.`
        )}
        confirmLabel={t('彻底清理', 'Purge')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={() => {
          void handlePurgeData();
        }}
      />

      <ConfirmDialog
        isOpen={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('删除环境', 'Delete profile')}
        description={t(
          `确定将「${environment.name}」移入回收站吗？本地登录态会保留，可随时恢复。`,
          `Move "${environment.name}" to Trash? Cookies and session data stay intact until emptied.`
        )}
        confirmLabel={t('移入回收站', 'Move to trash')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={() => {
          void deleteEnvironment(environment.id)
            .then(() => {
              setDeleteOpen(false);
              onDeleted?.();
              showNotification('info', t('已移入回收站', 'Moved to Trash'));
            })
            .catch((error) => {
              showNotification('error', formatDesktopError(error, locale));
            });
        }}
      />

      {healthState ? (
        <EnvironmentHealthDialog
          env={environment}
          report={healthState.report}
          mode={healthState.mode}
          onClose={() => setHealthState(null)}
          onConfirmLaunch={() => {
            setHealthState(null);
            void performLaunch();
          }}
        />
      ) : null}

      {guardReport ? (
        <LaunchGuardDialog
          env={environment}
          report={guardReport}
          onCancel={() => setGuardReport(null)}
          onForceLaunch={() => {
            setGuardReport(null);
            void performLaunch();
          }}
        />
      ) : null}
    </div>
  );
}

function GroupedSection({
  title,
  footer,
  children,
}: {
  readonly title: string;
  readonly footer?: string;
  readonly children: ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-1.5 px-1 text-[12px] font-semibold text-ink-secondary">
        {title}
      </h3>
      <div className="divide-y divide-line-subtle overflow-hidden rounded-[12px] border border-line bg-surface shadow-card">
        {children}
      </div>
      {footer ? (
        <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-ink-muted">
          {footer}
        </p>
      ) : null}
    </section>
  );
}

function RightAlignedRow({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 text-[12.5px]">
      <span className="shrink-0 font-medium text-ink-secondary">{label}</span>
      <div className="min-w-0 text-right">{children}</div>
    </div>
  );
}
