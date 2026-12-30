import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Download,
  FolderCog,
  FolderOpen,
  Monitor,
  Moon,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import type {
  AppLocale,
  AppSettings,
  StorageDirectoryInfo,
  ThemeMode,
} from '@mirage/shared-util-domain';
import { systemApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useSettingsStore } from '@mirage/settings-data-access';
import {
  AppSelect,
  AppSwitch,
  Button,
  ConfirmDialog,
  cn,
} from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface GeneralSettingsSectionProps {
  readonly onDataRestored: () => void;
}

const APPEARANCE_CARDS: readonly {
  readonly id: ThemeMode;
  readonly zh: string;
  readonly en: string;
  readonly previewClass: string;
  readonly icon: typeof Sun;
}[] = [
  {
    id: 'light',
    zh: '柔雾 Pastel Silk',
    en: 'Pastel Silk',
    previewClass: 'bg-gradient-to-br from-[#fff0e7] via-[#feeef2] to-[#eaedff]',
    icon: Sparkles,
  },
  {
    id: 'pure-white',
    zh: '纯白极简',
    en: 'Pure White',
    previewClass: 'bg-white',
    icon: Sun,
  },
  {
    id: 'dark',
    zh: '深色主题',
    en: 'Dark',
    previewClass: 'bg-gradient-to-br from-[#1c1822] via-[#17161e] to-[#12141c]',
    icon: Moon,
  },
  {
    id: 'system',
    zh: '跟随系统',
    en: 'System',
    previewClass: 'bg-gradient-to-r from-[#fff0e7] to-[#17161e]',
    icon: Monitor,
  },
];

export function GeneralSettingsSection({
  onDataRestored,
}: GeneralSettingsSectionProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const settings = useSettingsStore((s) => s.settings);
  const themeMode = useSettingsStore((s) => s.themeMode);
  const setThemeMode = useSettingsStore((s) => s.setThemeMode);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const saveSettings = useSettingsStore((s) => s.saveSettings);

  const [startupUrl, setStartupUrl] = useState(settings.startupUrl || '');
  const [globalProxyEnabled, setGlobalProxyEnabled] = useState(
    Boolean(settings.globalProxy?.enabled)
  );
  const [globalProxyAddress, setGlobalProxyAddress] = useState(
    settings.globalProxy?.address || ''
  );
  const [backupPassword, setBackupPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [storageInfo, setStorageInfo] = useState<StorageDirectoryInfo | null>(
    null
  );
  const [pendingDirAction, setPendingDirAction] = useState<{
    targetPath: string;
    mode: 'migrate' | 'switch' | 'merge-config';
    allowCreate: boolean;
    copyData: boolean;
    title: string;
    description: string;
    confirmLabel: string;
  } | null>(null);
  const [changingDir, setChangingDir] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void systemApi
      .getStorageInfo()
      .then((info) => {
        if (!cancelled && info) setStorageInfo(info);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [settings.dataPath]);

  const handleRequestMigrateToMirage = async () => {
    const target = storageInfo?.anchorDirectory;
    if (!target) return;
    try {
      const inspected = await systemApi.inspectStorageTarget(target, {
        allowCreate: true,
      });
      setPendingDirAction({
        targetPath: inspected.targetPath,
        mode: inspected.mode,
        allowCreate: !inspected.exists,
        copyData: inspected.mode === 'migrate',
        title: t('迁移数据到 Mirage 目录', 'Migrate data to Mirage folder'),
        description: t(
          `将复制当前数据（环境配置、代理订阅与已下载内核）到 ${inspected.targetPath} 并自动重启切换。原目录会保留作备份，确认前请先关闭所有运行中的浏览器窗口。`,
          `Copy your profiles, subscriptions, and kernels to ${inspected.targetPath} and restart. The original folder stays intact as a backup. Stop all running browser profiles first.`
        ),
        confirmLabel: t('复制并重启切换', 'Copy and restart'),
      });
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleSelectNewDataDir = async () => {
    try {
      const selected = await systemApi.selectFolder();
      if (selected.canceled || !selected.filePaths?.[0]) return;
      const pickedPath = selected.filePaths[0];
      const inspected = await systemApi.inspectStorageTarget(pickedPath, {
        allowCreate: true,
      });
      const isMigrate = inspected.mode === 'migrate';
      const isMerge = inspected.mode === 'merge-config';
      setPendingDirAction({
        targetPath: inspected.targetPath,
        mode: inspected.mode,
        allowCreate: !inspected.exists,
        copyData: isMigrate,
        title: isMigrate
          ? t('迁移数据目录', 'Migrate data folder')
          : isMerge
            ? t('合并配置到数据目录', 'Merge configuration into folder')
            : t('切换到已有数据目录', 'Switch to existing data folder'),
        description: isMigrate
          ? t(
              `将复制当前配置、环境、代理与内核到 ${inspected.targetPath} 并自动重启。原目录会保留作备份，请先关闭所有运行中的浏览器窗口。`,
              `Copy settings, profiles, proxies, and kernels to ${inspected.targetPath} and restart. The original folder remains as backup. Stop all running browsers first.`
            )
          : isMerge
            ? t(
                `将在 ${inspected.targetPath} 中写入当前配置并重启合并。`,
                `Write current settings into ${inspected.targetPath} and restart.`
              )
            : t(
                `检测到 ${inspected.targetPath} 为已有数据目录，将直接切换并重启应用。`,
                `Detected an existing data folder at ${inspected.targetPath}. Mirage will switch to it and restart.`
              ),
        confirmLabel: isMigrate
          ? t('复制并重启', 'Copy and restart')
          : t('切换并重启', 'Switch and restart'),
      });
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleConfirmDirChange = async () => {
    if (!pendingDirAction || changingDir) return;
    setChangingDir(true);
    try {
      await systemApi.changeConfigDir(pendingDirAction.targetPath, {
        allowCreate: pendingDirAction.allowCreate,
        copyData: pendingDirAction.copyData,
      });
      showNotification(
        'info',
        t(
          '正在准备重启并切换数据目录…',
          'Preparing to restart and switch data folder…'
        )
      );
      setPendingDirAction(null);
    } catch (error) {
      setPendingDirAction(null);
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setChangingDir(false);
    }
  };

  const handleSave = async (patch: Partial<AppSettings>) => {
    setSaving(true);
    try {
      const ok = await saveSettings({
        ...settings,
        ...patch,
      });
      if (ok) {
        showNotification('success', t('设置已保存', 'Settings saved'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleExportBackup = async () => {
    if (!backupPassword.trim()) {
      showNotification(
        'warning',
        t('请先输入备份加密密码', 'Enter a backup password first')
      );
      return;
    }
    try {
      await systemApi.exportBackup(backupPassword);
      showNotification('success', t('加密备份已导出', 'Encrypted backup exported'));
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  const handleRestoreBackup = async () => {
    if (!backupPassword.trim()) {
      showNotification(
        'warning',
        t('请先输入备份解密密码', 'Enter the backup password first')
      );
      return;
    }
    try {
      await systemApi.restoreBackup(backupPassword);
      onDataRestored();
      showNotification('success', t('备份已恢复', 'Backup restored'));
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <h3 className="text-ui-base font-semibold text-ink">
          {t('外观与语言', 'Appearance and language')}
        </h3>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {APPEARANCE_CARDS.map((card) => {
            const Icon = card.icon;
            const selected = themeMode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  void setThemeMode(card.id);
                }}
                className={cn(
                  'flex cursor-pointer flex-col gap-2 rounded-card border p-2.5 text-left transition-all',
                  selected
                    ? 'border-brand-violet bg-surface shadow-card ring-2 ring-brand-violet/20'
                    : 'border-line bg-surface/60 hover:bg-surface'
                )}
              >
                <div
                  className={cn(
                    'h-12 w-full rounded-item border border-line',
                    card.previewClass
                  )}
                />
                <span className="flex items-center gap-1.5 text-ui-xs font-medium text-ink">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t(card.zh, card.en)}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-ui-xs text-ink-secondary">
            {t('界面语言', 'Interface language')}
          </span>
          <AppSelect
            ariaLabel={t('界面语言', 'Interface language')}
            value={locale}
            className="w-40"
            options={[
              { value: 'zh-CN', label: '简体中文' },
              { value: 'en-US', label: 'English' },
            ]}
            onChange={(nextValue) => {
              void setLocale(nextValue as AppLocale);
            }}
          />
        </div>
      </section>

      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <h3 className="text-ui-base font-semibold text-ink">
          {t('启动与安全策略', 'Launch and safety')}
        </h3>

        <AppSwitch
          label={t('启动前执行五项安全自检', 'Run safety check before launch')}
          description={t(
            '自动核验代理出口、时区、语言、WebRTC 防泄露与内核状态；全部通过时静默启动，仅存在异常项时弹窗提示。',
            'Verify exit IP, timezone, language, WebRTC lock, and kernel status; launches silently when all pass and only prompts on warnings or failures.'
          )}
          isSelected={settings.requireHealthCheckOnLaunch !== false}
          onChange={(checked) => {
            void handleSave({ requireHealthCheckOnLaunch: checked });
          }}
        />

        <AppSwitch
          label={t('省内存启动模式', 'Memory saver mode')}
          description={t(
            '为多开环境启用浏览器 Memory Saver 与缓存上限控制。',
            'Enable Chromium Memory Saver and cache limits for concurrent profiles.'
          )}
          isSelected={Boolean(settings.memorySaverMode)}
          onChange={(checked) => {
            void handleSave({ memorySaverMode: checked });
          }}
        />

        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('默认启动页', 'Default startup URL')}
          </label>
          <div className="flex gap-2">
            <input
              type="url"
              value={startupUrl}
              onChange={(event) => setStartupUrl(event.target.value)}
              placeholder="https://..."
              className="ui-input h-9 flex-1 !rounded-[9px] px-3 text-ui-xs"
            />
            <Button
              type="button"
              isDisabled={saving}
              onPress={() => {
                void handleSave({ startupUrl: startupUrl.trim() });
              }}
              className="inline-flex h-9 cursor-pointer items-center justify-center rounded-[9px] bg-[#2563EB] px-4 text-ui-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#1D4ED8] disabled:opacity-55"
            >
              {t('保存', 'Save')}
            </Button>
          </div>
        </div>
      </section>

      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <h3 className="text-ui-base font-semibold text-ink">
          {t('全局下载代理', 'Global proxy')}
        </h3>
        <AppSwitch
          label={t('启用全局代理', 'Enable global proxy')}
          description={t(
            '用于下载官方组件与未绑定独立代理的环境。',
            'Used for downloading verified components and profiles without a bound proxy.'
          )}
          isSelected={globalProxyEnabled}
          onChange={(checked) => {
            setGlobalProxyEnabled(checked);
            void handleSave({
              globalProxy: { enabled: checked, address: globalProxyAddress },
            });
          }}
        />
        <div className="flex gap-2">
          <input
            type="text"
            value={globalProxyAddress}
            onChange={(event) => setGlobalProxyAddress(event.target.value)}
            placeholder="http://127.0.0.1:7890"
            className="ui-input h-9 flex-1 !rounded-[9px] px-3 font-mono text-ui-xs"
          />
          <Button
            type="button"
            variant="ghost"
            isDisabled={saving}
            onPress={() => {
              void handleSave({
                globalProxy: {
                  enabled: globalProxyEnabled,
                  address: globalProxyAddress.trim(),
                },
              });
            }}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui-xs font-medium"
          >
            {t('保存地址', 'Save address')}
          </Button>
        </div>
      </section>

      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-ui-base font-semibold text-ink">
                {t('数据目录与离线加密备份', 'Data directory and backup')}
              </h3>
              {storageInfo?.isLegacyDirectory ? (
                <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  {t('旧目录', 'Legacy')}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 truncate font-mono text-ui-xs text-ink-muted">
              {storageInfo?.dataDirectory ||
                settings.dataPath ||
                t('默认应用数据目录', 'Default app data path')}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {storageInfo?.isLegacyDirectory && storageInfo.anchorDirectory ? (
              <Button
                type="button"
                variant="ghost"
                onPress={() => {
                  void handleRequestMigrateToMirage();
                }}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-chip border border-[#2563EB]/25 bg-[#2563EB]/10 px-3 text-ui-xs font-medium text-[#2563EB] transition-colors hover:bg-[#2563EB]/16 dark:border-[#60A5FA]/30 dark:bg-[#3B82F6]/18 dark:text-[#60A5FA]"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                <span>{t('迁移到 Mirage', 'Migrate to Mirage')}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              onPress={() => {
                void handleSelectNewDataDir();
              }}
              className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs"
            >
              <FolderCog className="h-3.5 w-3.5" />
              <span>{t('更改目录', 'Change folder')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              onPress={() => {
                void systemApi.openDataDir();
              }}
              className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{t('打开目录', 'Open folder')}</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={backupPassword}
            onChange={(event) => setBackupPassword(event.target.value)}
            placeholder={t('输入备份加密密码', 'Enter backup password')}
            className="ui-input h-9 min-w-[200px] flex-1 !rounded-[9px] px-3 text-ui-xs"
          />
          <Button
            type="button"
            variant="ghost"
            onPress={() => {
              void handleExportBackup();
            }}
            className="ui-btn-secondary h-9 rounded-control px-3 text-ui-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('导出备份', 'Export backup')}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            onPress={() => {
              void handleRestoreBackup();
            }}
            className="ui-btn-secondary h-9 rounded-control px-3 text-ui-xs font-medium"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{t('恢复备份', 'Restore backup')}</span>
          </Button>
        </div>
      </section>

      <ConfirmDialog
        isOpen={Boolean(pendingDirAction)}
        onOpenChange={(open) => {
          if (!open && !changingDir) setPendingDirAction(null);
        }}
        title={pendingDirAction?.title || ''}
        description={pendingDirAction?.description || ''}
        confirmLabel={pendingDirAction?.confirmLabel || t('确认', 'Confirm')}
        cancelLabel={t('取消', 'Cancel')}
        onConfirm={() => {
          void handleConfirmDirChange();
        }}
      />
    </div>
  );
}
