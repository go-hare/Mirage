import { useEffect, useMemo, useState } from 'react';
import {
  normalizeEnvironmentTags,
  type BatchCreateEnvironmentsInput,
  type BrowserEngineType,
  type ChromeEnvironment,
  type FingerprintBrand,
  type FingerprintConfig,
  type FingerprintPlatform,
  type FingerprintSpoofingOptions,
  type ManagedProxy,
  type ProfileMode,
  type ProxySubscription,
} from '@mirage/shared-util-domain';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import {
  AppModal,
  AppSelect,
  Button,
  Checkbox,
  Input,
  NodePickerPopover,
  Switch,
  TextArea,
  cn,
} from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';
import {
  COMMON_LANGUAGE_PRESETS,
  COMMON_TIMEZONE_PRESETS,
  DESKTOP_DEVICE_PRESETS,
  matchDevicePreset,
} from './device-presets';

type OutboundKind = 'direct' | 'standalone' | 'subscription';
type RegionSource = 'proxy' | 'system' | 'custom';

export interface ProfileEditorSubmitPayload {
  readonly name: string;
  readonly groupName: string;
  readonly notes: string;
  readonly mode: ProfileMode;
  readonly browserEngine: BrowserEngineType;
  readonly proxyId?: string;
  readonly proxyLabel?: string;
  readonly language?: string;
  readonly timezone?: string;
  readonly followProxyLanguage: boolean;
  readonly followProxyTimezone: boolean;
  readonly startupUrl?: string;
  readonly tags: string[];
  readonly fingerprintConfig?: Partial<FingerprintConfig>;
}

export interface ProfileEditorModalProps {
  readonly open: boolean;
  readonly original: ChromeEnvironment | null;
  readonly managedProxies: readonly ManagedProxy[];
  readonly subscriptions: readonly ProxySubscription[];
  readonly hasFingerprintKernel: boolean;
  readonly hasCamoufoxKernel?: boolean;
  readonly onClose: () => void;
  readonly onSave: (payload: ProfileEditorSubmitPayload) => Promise<void>;
  readonly onCreateBatch?: (
    payload: BatchCreateEnvironmentsInput
  ) => Promise<void>;
}

const DEFAULT_SPOOFING: FingerprintSpoofingOptions = {
  canvas: true,
  audio: true,
  font: true,
  clientrects: true,
  gpu: true,
};

function defaultPlatformForHost(): FingerprintPlatform {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  return 'windows';
}

function createInitialFingerprintConfig(
  original: ChromeEnvironment | null
): FingerprintConfig {
  if (original?.fingerprintConfig) {
    return {
      ...original.fingerprintConfig,
      windowSize: { ...original.fingerprintConfig.windowSize },
      spoofing: { ...original.fingerprintConfig.spoofing },
    };
  }
  const hostPlatform = defaultPlatformForHost();
  return {
    seed: Math.floor(100000 + Math.random() * 2000000000),
    platform: hostPlatform,
    platformVersion:
      hostPlatform === 'macos'
        ? '15.3.1'
        : hostPlatform === 'linux'
          ? '6.11.0'
          : '15.0.0',
    brand: 'Chrome',
    hardwareConcurrency: 8,
    windowSize: { width: 1536, height: 864 },
    spoofing: { ...DEFAULT_SPOOFING },
  };
}

export function ProfileEditorModal({
  open,
  original,
  managedProxies,
  subscriptions,
  hasFingerprintKernel,
  hasCamoufoxKernel = false,
  onClose,
  onSave,
  onCreateBatch,
}: ProfileEditorModalProps) {
  const { locale, t } = useI18n();
  const isEditing = Boolean(original);

  const [name, setName] = useState('');
  const [mode, setMode] = useState<ProfileMode>('persistent');
  const [browserEngine, setBrowserEngine] =
    useState<BrowserEngineType>('fingerprint-chromium');
  const [outboundKind, setOutboundKind] = useState<OutboundKind>('direct');
  const [standaloneProxyId, setStandaloneProxyId] = useState('');
  const [subscriptionId, setSubscriptionId] = useState('');
  const [subscriptionNodeId, setSubscriptionNodeId] = useState('');
  const [langSource, setLangSource] = useState<RegionSource>('system');
  const [language, setLanguage] = useState('');
  const [tzSource, setTzSource] = useState<RegionSource>('system');
  const [timezone, setTimezone] = useState('');
  const [startupUrl, setStartupUrl] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [fpConfig, setFpConfig] = useState<FingerprintConfig>(() =>
    createInitialFingerprintConfig(original)
  );
  const [usePresetSystem, setUsePresetSystem] = useState(true);
  const [batchEnabled, setBatchEnabled] = useState(false);
  const [batchCount, setBatchCount] = useState(2);
  const [batchStartNumber, setBatchStartNumber] = useState(1);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState('');

  const standaloneProxies = useMemo(
    () => managedProxies.filter((p) => !p.subscriptionId && !p.isBuiltin),
    [managedProxies]
  );

  const activeSubNodes = useMemo(
    () =>
      subscriptionId
        ? managedProxies.filter((p) => p.subscriptionId === subscriptionId)
        : [],
    [managedProxies, subscriptionId]
  );

  useEffect(() => {
    if (!open) return;
    setErrorText('');
    setBatchEnabled(false);
    setBatchCount(2);
    setBatchStartNumber(1);

    if (original) {
      setName(original.name);
      setMode(original.mode === 'ephemeral' ? 'ephemeral' : 'persistent');
      setBrowserEngine(
        original.browserEngine === 'camoufox'
          ? 'camoufox'
          : 'fingerprint-chromium'
      );
      const bound = original.proxyId
        ? managedProxies.find((p) => p.id === original.proxyId)
        : undefined;
      if (bound?.subscriptionId) {
        setOutboundKind('subscription');
        setSubscriptionId(bound.subscriptionId);
        setSubscriptionNodeId(bound.id);
        setStandaloneProxyId('');
      } else if (bound && !bound.isBuiltin) {
        setOutboundKind('standalone');
        setStandaloneProxyId(bound.id);
        setSubscriptionId('');
        setSubscriptionNodeId('');
      } else {
        setOutboundKind('direct');
        setStandaloneProxyId('');
        setSubscriptionId('');
        setSubscriptionNodeId('');
      }
      const rawLang = original.language?.trim() || '';
      if (
        original.followProxyLanguage === true ||
        rawLang.toLowerCase() === 'auto'
      ) {
        setLangSource('proxy');
        setLanguage('');
      } else if (rawLang) {
        setLangSource('custom');
        setLanguage(rawLang);
      } else {
        setLangSource('system');
        setLanguage('');
      }
      const isBoundProxied = Boolean(bound && !bound.isBuiltin);
      const rawTz = original.timezone?.trim() || '';
      if (
        original.followProxyTimezone === true ||
        (original.followProxyTimezone === undefined && !rawTz && isBoundProxied)
      ) {
        setTzSource('proxy');
        setTimezone('');
      } else if (rawTz) {
        setTzSource('custom');
        setTimezone(rawTz);
      } else {
        setTzSource('system');
        setTimezone('');
      }
      setStartupUrl(original.startupUrl || '');
      setTagsText(original.tags.join(', '));
      setNotes(original.notes || '');
      setFpConfig(createInitialFingerprintConfig(original));
      setUsePresetSystem(false);
    } else {
      setName('');
      setMode('persistent');
      setBrowserEngine('fingerprint-chromium');
      setOutboundKind('direct');
      setStandaloneProxyId('');
      setSubscriptionId('');
      setSubscriptionNodeId('');
      setLangSource('system');
      setLanguage('');
      setTzSource('system');
      setTimezone('');
      setStartupUrl('');
      setTagsText('');
      setNotes('');
      setFpConfig(createInitialFingerprintConfig(null));
      setUsePresetSystem(true);
    }
  }, [open, original, hasFingerprintKernel, managedProxies]);

  const handleOutboundKindChange = (nextKind: OutboundKind) => {
    setOutboundKind(nextKind);
    setErrorText('');
    if (nextKind === 'subscription' && !subscriptionId && subscriptions[0]) {
      const firstSub = subscriptions[0];
      setSubscriptionId(firstSub.id);
      const subNodes = managedProxies.filter(
        (p) => p.subscriptionId === firstSub.id
      );
      if (subNodes.length === 1) {
        setSubscriptionNodeId(subNodes[0].id);
      }
    }
    // Smart auto-linkage matching Safarier: keep system/proxy synced with outbound (leave custom untouched)
    if (nextKind !== 'direct') {
      if (langSource === 'system') setLangSource('proxy');
      if (tzSource === 'system') setTzSource('proxy');
    } else {
      if (langSource === 'proxy') setLangSource('system');
      if (tzSource === 'proxy') setTzSource('system');
    }
  };

  const handleSubscriptionChange = (nextSubId: string) => {
    setSubscriptionId(nextSubId);
    setErrorText('');
    const subNodes = managedProxies.filter((p) => p.subscriptionId === nextSubId);
    if (subNodes.length === 1) {
      setSubscriptionNodeId(subNodes[0].id);
    } else if (!subNodes.some((node) => node.id === subscriptionNodeId)) {
      setSubscriptionNodeId('');
    }
  };

  const selectedPresetId = usePresetSystem
    ? 'system'
    : matchDevicePreset(fpConfig)?.id || 'custom';

  const handlePresetChange = (presetId: string) => {
    if (presetId === 'system') {
      setUsePresetSystem(true);
      return;
    }
    setUsePresetSystem(false);
    const preset = DESKTOP_DEVICE_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setFpConfig({
      ...fpConfig,
      platform: preset.platform,
      platformVersion: preset.platformVersion,
      brand: preset.brand,
      hardwareConcurrency: preset.hardwareConcurrency,
      windowSize: { ...preset.windowSize },
    });
  };

  const handleSubmit = async () => {
    setErrorText('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorText(t('请填写环境名称', 'Please enter a profile name'));
      return;
    }

    let resolvedProxyId: string | undefined;
    if (outboundKind === 'standalone') {
      if (!standaloneProxyId) {
        setErrorText(t('请选择独立代理', 'Please select a standalone proxy'));
        return;
      }
      resolvedProxyId = standaloneProxyId;
    } else if (outboundKind === 'subscription') {
      if (!subscriptionId || !subscriptionNodeId) {
        setErrorText(t('请选择订阅与节点', 'Please select a subscription and node'));
        return;
      }
      resolvedProxyId = subscriptionNodeId;
    }

    if (
      outboundKind === 'direct' &&
      (langSource === 'proxy' || tzSource === 'proxy')
    ) {
      setErrorText(
        t(
          '「跟随代理」需要选择独立代理或订阅节点',
          'Follow proxy requires selecting a standalone proxy or subscription node'
        )
      );
      return;
    }

    if (langSource === 'custom' && !language.trim()) {
      setErrorText(
        t('请填写语言标签（例如 en-US）', 'Enter a language tag such as en-US')
      );
      return;
    }
    if (tzSource === 'custom' && !timezone.trim()) {
      setErrorText(
        t(
          '请填写时区标识（例如 America/Los_Angeles）',
          'Enter an IANA timezone such as America/Los_Angeles'
        )
      );
      return;
    }

    const trimmedUrl = startupUrl.trim();
    let normalizedUrl: string | undefined;
    if (trimmedUrl) {
      normalizedUrl = trimmedUrl.includes('://')
        ? trimmedUrl
        : `https://${trimmedUrl}`;
      try {
        const parsed = new URL(normalizedUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          setErrorText(
            t('起始网址仅支持 HTTP 或 HTTPS', 'Startup URL must use HTTP or HTTPS')
          );
          return;
        }
      } catch {
        setErrorText(t('起始网址格式无效', 'Invalid startup URL'));
        return;
      }
    }

    const resolvedProxy = resolvedProxyId
      ? managedProxies.find((p) => p.id === resolvedProxyId)
      : undefined;

    setBusy(true);
    try {
      if (!isEditing && batchEnabled && onCreateBatch) {
        await onCreateBatch({
          namePrefix: trimmedName,
          groupName: original?.groupName || '默认分组',
          count: Math.min(50, Math.max(2, batchCount)),
          startNumber: Math.max(1, batchStartNumber),
          notes: notes.trim(),
          browserEngine,
          proxyMode: resolvedProxyId ? 'single' : 'none',
          proxyIds: resolvedProxyId ? [resolvedProxyId] : undefined,
          tags: normalizeEnvironmentTags(tagsText),
        });
        onClose();
        return;
      }

      await onSave({
        name: trimmedName,
        groupName: original?.groupName || '默认分组',
        notes: notes.trim(),
        mode,
        browserEngine,
        proxyId: resolvedProxyId,
        proxyLabel: resolvedProxy?.name,
        language:
          langSource === 'custom'
            ? language.trim()
            : langSource === 'proxy'
              ? 'auto'
              : undefined,
        timezone: tzSource === 'custom' ? timezone.trim() : undefined,
        followProxyLanguage: langSource === 'proxy',
        followProxyTimezone: tzSource === 'proxy',
        startupUrl: normalizedUrl,
        tags: normalizeEnvironmentTags(tagsText),
        fingerprintConfig: usePresetSystem && !isEditing ? undefined : fpConfig,
      });
      onClose();
    } catch (error) {
      useNotificationStore
        .getState()
        .showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  const showEnginePicker =
    Boolean(hasCamoufoxKernel) || original?.browserEngine === 'camoufox';
  const isCamoufox = browserEngine === 'camoufox';
  const spoofingActive = isCamoufox ? Boolean(hasCamoufoxKernel) : hasFingerprintKernel;

  return (
    <AppModal
      isOpen={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={isEditing ? t('编辑环境', 'Edit profile') : t('新建环境', 'New profile')}
      size="lg"
      className="w-full !max-w-[580px]"
      footer={
        <>
          <div className="mr-auto min-w-0">
            {errorText ? (
              <span className="text-ui-xs font-medium text-danger">
                {errorText}
              </span>
            ) : original?.isRunning ? (
              <span className="text-ui-xs text-ink-muted">
                {t(
                  '环境正在运行，部分修改需下次启动后生效',
                  'Profile is running; some changes apply on next launch'
                )}
              </span>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={onClose}
            className="h-8.5 rounded-[10px] border border-line bg-surface px-4 text-[12.5px] font-medium text-ink transition-colors hover:bg-surface-muted"
          >
            {t('取消', 'Cancel')}
          </Button>
          <Button
            type="button"
            isDisabled={busy || !name.trim()}
            onPress={() => {
              void handleSubmit();
            }}
            className="inline-flex h-8.5 cursor-pointer items-center justify-center rounded-[10px] bg-[#2563EB] px-5 text-[12.5px] font-semibold text-white shadow-xs transition-colors hover:bg-[#1D4ED8] disabled:opacity-55"
          >
            {busy
              ? t('处理中', 'Saving')
              : isEditing
                ? t('保存', 'Save')
                : t('创建', 'Create')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <EditorSection
          footer={
            mode === 'persistent'
              ? t(
                  isEditing
                    ? 'Cookie、登录状态和缓存保存在磁盘，下次启动还在。模式创建后不能更改。'
                    : 'Cookie、登录状态和缓存保存在磁盘，下次启动还在。',
                  isEditing
                    ? 'Cookies, logins, and cache persist on disk. Mode cannot be changed after creation.'
                    : 'Cookies, logins, and cache persist on disk across launches.'
                )
              : t(
                  isEditing
                    ? '数据仅存于临时目录，关闭浏览器即自动清空。模式创建后不能更改。'
                    : '数据仅存于临时目录，关闭浏览器即自动清空。',
                  isEditing
                    ? 'Data lives in a temp folder and is wiped when closed. Mode cannot be changed after creation.'
                    : 'Data lives in a temp folder and is automatically wiped when closed.'
                )
          }
        >
          <EditorRow label={t('名称', 'Name')}>
            <Input
              fullWidth
              variant="secondary"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setErrorText('');
              }}
              placeholder={t('例如：美国-工作', 'For example: US-Work')}
              className="h-8 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 !text-[12.5px] text-ink shadow-none"
            />
          </EditorRow>
          <EditorRow label={t('沙盒模式', 'Mode')}>
            <div className="grid w-full grid-cols-2 gap-1 rounded-[9px] bg-surface-muted p-0.5">
              {(
                [
                  ['persistent', '持久', 'Persistent'],
                  ['ephemeral', '临时', 'Ephemeral'],
                ] as const
              ).map(([value, zh, en]) => (
                <button
                  key={value}
                  type="button"
                  disabled={isEditing}
                  onClick={() => setMode(value)}
                  className={cn(
                    'h-7 cursor-pointer rounded-[7px] text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed',
                    mode === value
                      ? 'bg-surface text-ink shadow-card'
                      : 'text-ink-secondary hover:text-ink'
                  )}
                >
                  {t(zh, en)}
                </button>
              ))}
            </div>
          </EditorRow>
        </EditorSection>

        <EditorSection
          title={t('网络', 'Network')}
          footer={
            outboundKind === 'direct'
              ? t('不经过代理。', 'Direct connection without a proxy.')
              : outboundKind === 'standalone'
                ? t(
                    '使用本机加密保存的独立代理，断连时严格阻断不回退直连。',
                    'Uses an encrypted standalone proxy with Fail-Closed blocking.'
                  )
                : t(
                    '启动时经内置 sing-box 转成本地代理通道，节点连不上时页面加载失败，绝不退回直连。',
                    'Routes through built-in sing-box in Fail-Closed mode; never falls back to direct.'
                  )
          }
        >
          <EditorRow label={t('出站', 'Outbound')}>
            <div className="grid w-full grid-cols-3 gap-1 rounded-[9px] bg-surface-muted p-0.5">
              {(
                [
                  ['direct', '直连', 'Direct'],
                  ['standalone', '独立代理', 'Manual'],
                  ['subscription', '订阅节点', 'Subscription'],
                ] as const
              ).map(([value, zh, en]) => (
                <button
                  key={value}
                  type="button"
                  disabled={Boolean(original?.isRunning)}
                  onClick={() => handleOutboundKindChange(value)}
                  className={cn(
                    'h-7 cursor-pointer rounded-[7px] text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed',
                    outboundKind === value
                      ? 'bg-surface text-ink shadow-card'
                      : 'text-ink-secondary hover:text-ink'
                  )}
                >
                  {t(zh, en)}
                </button>
              ))}
            </div>
          </EditorRow>

          {outboundKind === 'standalone' ? (
            <EditorRow label={t('代理', 'Proxy')}>
              <AppSelect
                ariaLabel={t('代理', 'Proxy')}
                value={standaloneProxyId}
                isDisabled={Boolean(original?.isRunning)}
                placeholder={
                  standaloneProxies.length === 0
                    ? t('暂无独立代理', 'No standalone proxies')
                    : t('选择独立代理', 'Select proxy')
                }
                options={standaloneProxies.map((proxy) => ({
                  value: proxy.id,
                  label: `${proxy.name} — ${proxy.protocol.toUpperCase()} ${proxy.host}:${proxy.port}`,
                }))}
                onChange={(nextValue) => {
                  setStandaloneProxyId(nextValue);
                  setErrorText('');
                }}
              />
            </EditorRow>
          ) : null}

          {outboundKind === 'subscription' ? (
            <>
              <EditorRow label={t('订阅', 'Subscription')}>
                <AppSelect
                  ariaLabel={t('订阅', 'Subscription')}
                  value={subscriptionId}
                  isDisabled={Boolean(original?.isRunning)}
                  placeholder={
                    subscriptions.length === 0
                      ? t('请先添加订阅', 'Add a subscription first')
                      : t('选择订阅', 'Select subscription')
                  }
                  options={subscriptions.map((sub) => ({
                    value: sub.id,
                    label: `${sub.name}（${t(`${sub.nodeCount} 个节点`, `${sub.nodeCount} nodes`)}）`,
                  }))}
                  onChange={handleSubscriptionChange}
                />
              </EditorRow>
              <EditorRow label={t('节点', 'Node')}>
                <NodePickerPopover
                  value={subscriptionNodeId}
                  items={activeSubNodes}
                  subscriptions={subscriptions}
                  disabled={!subscriptionId || Boolean(original?.isRunning)}
                  onChange={(nextId) => {
                    setSubscriptionNodeId(nextId);
                    setErrorText('');
                  }}
                  placeholder={t('搜索并选择节点', 'Search and select node')}
                  noneLabel={t('不选择节点', 'Clear selection')}
                  searchPlaceholder={t('搜索节点名、服务器或协议', 'Search node, host, protocol')}
                  standaloneGroupLabel={t('订阅节点', 'Nodes')}
                  emptyLabel={t('没有匹配的节点', 'No matching nodes')}
                  className="h-8 !rounded-[9px] bg-surface-muted/75 text-[12.5px]"
                />
              </EditorRow>
            </>
          ) : null}
        </EditorSection>

        <EditorSection
          title={t('机型模拟', 'Device simulation')}
          footer={
            isCamoufox
              ? t(
                  'Camoufox (Firefox) 由引擎层自动保持指纹与环境一致性，启动时同步代理出口的时区、语言与窗口尺寸。',
                  'Camoufox (Firefox) maintains native C++ fingerprint coherence and syncs timezone, language, and window size on launch.'
                )
              : t(
                  '平台、核心数、视口尺寸与抗指纹噪声由 32-bit 种子在引擎层确定性生成，并跨重启保持一致。',
                  'Platform, CPU cores, viewport, and anti-fingerprint noise derive deterministically from a 32-bit seed.'
                )
          }
        >
          {showEnginePicker ? (
            <EditorRow label={t('浏览器内核', 'Engine')}>
              <div className="grid w-full grid-cols-2 gap-1 rounded-[9px] bg-surface-muted p-0.5">
                {(
                  [
                    ['fingerprint-chromium', 'Fingerprint Chromium'],
                    ['camoufox', 'Camoufox (Firefox)'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    disabled={Boolean(original?.isRunning)}
                    onClick={() => setBrowserEngine(value)}
                    className={cn(
                      'h-7 cursor-pointer rounded-[7px] text-[12px] font-medium transition-colors disabled:cursor-not-allowed',
                      browserEngine === value
                        ? 'bg-surface text-ink shadow-card'
                        : 'text-ink-secondary hover:text-ink'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </EditorRow>
          ) : null}
          <EditorRow label={t('模拟机型', 'Device preset')}>
            <AppSelect
              ariaLabel={t('模拟机型', 'Device preset')}
              value={selectedPresetId}
              isDisabled={Boolean(original?.isRunning)}
              options={[
                {
                  value: 'system',
                  label: t('跟随系统（默认）', 'System default'),
                },
                ...DESKTOP_DEVICE_PRESETS.map((preset) => ({
                  value: preset.id,
                  label: t(preset.labelZh, preset.labelEn),
                })),
                ...(selectedPresetId === 'custom'
                  ? [{ value: 'custom', label: t('自定义配置', 'Custom') }]
                  : []),
              ]}
              onChange={handlePresetChange}
            />
          </EditorRow>

          {!usePresetSystem ? (
            <>
              <EditorRow label={t('硬件参数', 'Hardware')}>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <AppSelect
                    ariaLabel={t('平台', 'Platform')}
                    value={fpConfig.platform}
                    isDisabled={Boolean(original?.isRunning)}
                    triggerClassName="px-2"
                    options={[
                      { value: 'windows', label: 'Windows' },
                      { value: 'macos', label: 'macOS' },
                      { value: 'linux', label: 'Linux' },
                    ]}
                    onChange={(nextValue) =>
                      setFpConfig({
                        ...fpConfig,
                        platform: nextValue as FingerprintPlatform,
                      })
                    }
                  />
                  <AppSelect
                    ariaLabel={t('品牌', 'Brand')}
                    value={fpConfig.brand}
                    isDisabled={Boolean(original?.isRunning)}
                    triggerClassName="px-2"
                    options={[
                      { value: 'Chrome', label: 'Chrome' },
                      { value: 'Edge', label: 'Edge' },
                      { value: 'Opera', label: 'Opera' },
                      { value: 'Vivaldi', label: 'Vivaldi' },
                    ]}
                    onChange={(nextValue) =>
                      setFpConfig({
                        ...fpConfig,
                        brand: nextValue as FingerprintBrand,
                      })
                    }
                  />
                  <AppSelect
                    ariaLabel="CPU"
                    value={String(fpConfig.hardwareConcurrency)}
                    isDisabled={Boolean(original?.isRunning)}
                    triggerClassName="px-2"
                    options={[4, 6, 8, 12, 16].map((cores) => ({
                      value: String(cores),
                      label: `${cores} ${t('核', 'cores')}`,
                    }))}
                    onChange={(nextValue) =>
                      setFpConfig({
                        ...fpConfig,
                        hardwareConcurrency: Number(nextValue),
                      })
                    }
                  />
                  <AppSelect
                    ariaLabel={t('视口', 'Viewport')}
                    value={`${fpConfig.windowSize.width}x${fpConfig.windowSize.height}`}
                    isDisabled={Boolean(original?.isRunning)}
                    triggerClassName="px-2"
                    options={[
                      '1366x768',
                      '1440x900',
                      '1536x864',
                      '1600x900',
                      '1920x1080',
                    ].map((size) => ({
                      value: size,
                      label: size.replace('x', ' × '),
                    }))}
                    onChange={(nextValue) => {
                      const [w, h] = nextValue.split('x').map(Number);
                      setFpConfig({
                        ...fpConfig,
                        windowSize: { width: w, height: h },
                      });
                    }}
                  />
                </div>
              </EditorRow>
              <EditorRow label={t('网页看到的', 'Web visible')}>
                <span className="text-[12.5px] text-ink-secondary">
                  {fpConfig.platform} · {fpConfig.brand} ·{' '}
                  {fpConfig.hardwareConcurrency} {t('核', 'cores')} ·{' '}
                  {fpConfig.windowSize.width} × {fpConfig.windowSize.height}
                </span>
              </EditorRow>
            </>
          ) : null}
        </EditorSection>

        <EditorSection
          title={t('区域与语言', 'Region and language')}
          footer={
            langSource === 'proxy' || tzSource === 'proxy'
              ? t(
                  '跟随代理：每次启动前通过代理查询出口 IP 所在国家与时区，自动同步主线程与 Worker。',
                  'Follow proxy: queries exit IP country and timezone on every launch and syncs across workers.'
                )
              : t(
                  '跟随系统时使用当前设备的默认语言和时区。',
                  'System default uses your device language and timezone.'
                )
          }
        >
          <EditorRow label={t('语言', 'Language')}>
            <div className="flex flex-col gap-1.5">
              <AppSelect
                ariaLabel={t('语言', 'Language')}
                value={langSource}
                options={[
                  {
                    value: 'proxy',
                    label: t(
                      '跟随代理（按出口 IP 自动匹配）',
                      'Follow proxy (match exit IP)'
                    ),
                  },
                  { value: 'system', label: t('跟随系统', 'System default') },
                  { value: 'custom', label: t('自定义', 'Custom') },
                ]}
                onChange={(nextValue) => {
                  setLangSource(nextValue as RegionSource);
                  setErrorText('');
                }}
              />
              {langSource === 'custom' ? (
                <div className="flex gap-1.5">
                  <Input
                    fullWidth
                    variant="secondary"
                    type="text"
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                    placeholder="en-US"
                    className="h-8 flex-1 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 !text-[12.5px] text-ink shadow-none"
                  />
                  <AppSelect
                    ariaLabel={t('常用语言', 'Common languages')}
                    value=""
                    placeholder={t('常用', 'Presets')}
                    className="w-24 shrink-0"
                    popoverClassName="min-w-[168px]"
                    options={COMMON_LANGUAGE_PRESETS.map((item) => ({
                      value: item.code,
                      label: t(item.zh, item.en),
                    }))}
                    onChange={(nextValue) => setLanguage(nextValue)}
                  />
                </div>
              ) : null}
            </div>
          </EditorRow>

          <EditorRow label={t('时区', 'Timezone')}>
            <div className="flex flex-col gap-1.5">
              <AppSelect
                ariaLabel={t('时区', 'Timezone')}
                value={tzSource}
                options={[
                  {
                    value: 'proxy',
                    label: t(
                      '跟随代理（按出口 IP 自动匹配）',
                      'Follow proxy (match exit IP)'
                    ),
                  },
                  { value: 'system', label: t('跟随系统', 'System default') },
                  { value: 'custom', label: t('自定义', 'Custom') },
                ]}
                onChange={(nextValue) => {
                  setTzSource(nextValue as RegionSource);
                  setErrorText('');
                }}
              />
              {tzSource === 'custom' ? (
                <div className="flex gap-1.5">
                  <Input
                    fullWidth
                    variant="secondary"
                    type="text"
                    value={timezone}
                    onChange={(event) => setTimezone(event.target.value)}
                    placeholder="America/Los_Angeles"
                    className="h-8 flex-1 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 font-mono !text-[12.5px] text-ink shadow-none"
                  />
                  <AppSelect
                    ariaLabel={t('常用时区', 'Common timezones')}
                    value=""
                    placeholder={t('常用', 'Presets')}
                    className="w-24 shrink-0"
                    popoverClassName="min-w-[210px]"
                    options={COMMON_TIMEZONE_PRESETS.map((zone) => ({
                      value: zone,
                      label: zone,
                    }))}
                    onChange={(nextValue) => setTimezone(nextValue)}
                  />
                </div>
              ) : null}
            </div>
          </EditorRow>
        </EditorSection>

        <EditorSection
          title={t('隐私与指纹保护', 'Privacy and fingerprint protection')}
          footer={
            isCamoufox
              ? spoofingActive
                ? t(
                    'Camoufox (Firefox) 由 C++ 引擎层自动管理原生抗指纹与 WebRTC 防泄露。',
                    'Camoufox (Firefox) manages native C++ anti-fingerprint and WebRTC hardening automatically.'
                  )
                : t(
                    '尚未安装 Camoufox 内核，请前往「设置 → 组件」下载安装。',
                    'Camoufox is not installed yet. Download it in Settings → Components.'
                  )
              : spoofingActive
                ? t(
                    '基于 Fingerprint Chromium C++ 引擎级参数实现，按 32-bit 种子确定性加噪。',
                    'Enforced by Fingerprint Chromium C++ engine flags using a deterministic 32-bit seed.'
                  )
                : t(
                    '尚未安装 Fingerprint Chromium 内核，安装后以下开关在下次启动时自动生效。',
                    'Fingerprint Chromium is not installed yet. These toggles apply automatically once installed.'
                  )
          }
        >
          {(
            [
              {
                key: 'canvas',
                titleZh: 'Canvas 指纹防护',
                titleEn: 'Canvas fingerprint shield',
                detailZh: '对 Canvas 2D 像素读回按种子在引擎层确定性加噪',
                detailEn: 'Deterministic engine-level noise on Canvas 2D readback',
              },
              {
                key: 'audio',
                titleZh: 'Audio 音频指纹防护',
                titleEn: 'Audio fingerprint shield',
                detailZh: '对 Web Audio 采样输出按种子确定性加噪',
                detailEn: 'Deterministic noise on Web Audio buffer sampling',
              },
              {
                key: 'font',
                titleZh: '字体指纹防护',
                titleEn: 'Font fingerprint shield',
                detailZh: '引擎层稳定字体度量与可用字体集合',
                detailEn: 'Stabilizes font metrics and visible font enumeration',
              },
              {
                key: 'clientrects',
                titleZh: 'ClientRects 几何防护',
                titleEn: 'ClientRects geometry shield',
                detailZh: '对 DOM 边界框与布局度量按种子微调',
                detailEn: 'Deterministic micro-variance on DOM client rect metrics',
              },
              {
                key: 'gpu',
                titleZh: 'WebGL 与 GPU 硬件防护',
                titleEn: 'WebGL and GPU shield',
                detailZh: '稳定 WebGL 渲染器与显卡参数特征',
                detailEn: 'Masks real host GPU strings and WebGL signatures',
              },
            ] as const
          ).map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-ink">
                  {t(item.titleZh, item.titleEn)}
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
                  {t(item.detailZh, item.detailEn)}
                </div>
              </div>
              <Switch
                aria-label={t(item.titleZh, item.titleEn)}
                isSelected={fpConfig.spoofing[item.key]}
                isDisabled={Boolean(original?.isRunning)}
                onChange={(checked) =>
                  setFpConfig({
                    ...fpConfig,
                    spoofing: { ...fpConfig.spoofing, [item.key]: checked },
                  })
                }
                className="shrink-0"
              >
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch>
            </div>
          ))}
        </EditorSection>

        <EditorSection title={t('其他', 'Other')}>
          <EditorRow label={t('起始网址', 'Startup URL')}>
            <Input
              fullWidth
              variant="secondary"
              type="text"
              value={startupUrl}
              onChange={(event) => setStartupUrl(event.target.value)}
              placeholder="https://example.com"
              className="h-8 w-full !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 font-mono !text-[12.5px] text-ink shadow-none"
            />
          </EditorRow>
          <EditorRow label={t('备注', 'Notes')} alignTop>
            <TextArea
              fullWidth
              variant="secondary"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={1}
              placeholder={t('可选', 'Optional')}
              className="ui-scrollbar block !min-h-8 max-h-[92px] w-full resize-none !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-[6px] !text-[12.5px] !leading-[18px] text-ink shadow-none [field-sizing:content]"
            />
          </EditorRow>
          {!isEditing && onCreateBatch ? (
            <EditorRow label={t('批量创建', 'Batch')}>
              <div className="flex flex-wrap items-center gap-3">
                <Checkbox
                  isSelected={batchEnabled}
                  onChange={setBatchEnabled}
                >
                  <Checkbox.Content className="inline-flex cursor-pointer items-center gap-2 text-ui-xs text-ink-secondary">
                    <Checkbox.Control className="border-line-strong bg-surface">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t('一次创建多个环境', 'Create multiple profiles')}</span>
                  </Checkbox.Content>
                </Checkbox>
                {batchEnabled ? (
                  <div className="flex items-center gap-2 text-ui-xs">
                    <Input
                      variant="secondary"
                      type="number"
                      min={2}
                      max={50}
                      value={String(batchCount)}
                      onChange={(event) =>
                        setBatchCount(
                          Math.min(50, Math.max(2, Number(event.target.value) || 2))
                        )
                      }
                      className="h-7 w-16 !rounded-[8px] border border-line bg-surface-muted/75 !px-2 !py-0 !text-[12px] tabular-nums text-ink shadow-none"
                    />
                    <span className="text-ink-muted">
                      {t('个，起始编号', 'from #')}
                    </span>
                    <Input
                      variant="secondary"
                      type="number"
                      min={1}
                      value={String(batchStartNumber)}
                      onChange={(event) =>
                        setBatchStartNumber(
                          Math.max(1, Number(event.target.value) || 1)
                        )
                      }
                      className="h-7 w-16 !rounded-[8px] border border-line bg-surface-muted/75 !px-2 !py-0 !text-[12px] tabular-nums text-ink shadow-none"
                    />
                  </div>
                ) : null}
              </div>
            </EditorRow>
          ) : null}
        </EditorSection>
      </div>
    </AppModal>
  );
}

function EditorSection({
  title,
  footer,
  children,
}: {
  readonly title?: string;
  readonly footer?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section>
      {title ? (
        <h4 className="mb-1 px-1 text-[11.5px] font-semibold text-ink-secondary">
          {title}
        </h4>
      ) : null}
      <div className="divide-y divide-line-subtle overflow-hidden rounded-[12px] border border-line bg-surface">
        {children}
      </div>
      {footer ? (
        <p className="mt-1 px-1 text-[11px] leading-relaxed text-ink-muted">
          {footer}
        </p>
      ) : null}
    </section>
  );
}

function EditorRow({
  label,
  alignTop = false,
  children,
}: {
  readonly label: string;
  readonly alignTop?: boolean;
  readonly children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-1.5 px-3.5 py-2.5 sm:grid-cols-[100px_1fr] sm:gap-3',
        alignTop ? 'sm:items-start' : 'sm:items-center'
      )}
    >
      <span
        className={cn(
          'text-ui-xs font-medium text-ink-secondary',
          alignTop && 'sm:pt-[7px] !leading-[18px]'
        )}
      >
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
