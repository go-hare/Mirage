import { useEffect, useState } from 'react';
import {
  Cookie,
  Fingerprint,
  FolderOpen,
  Keyboard,
  Play,
  ScrollText,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import {
  formatProxyDisplayName,
  normalizeEnvironmentTags,
  type ChromeEnvironment,
  type EnvironmentStorageStats,
  type ManagedProxy,
} from '@mirage/shared-util-domain';
import { environmentApi } from '@mirage/shared-util-desktop';
import { useNotificationStore } from '@mirage/shared-data-access-ui';
import { AppDrawer, Button, StatusBadge } from '@mirage/shared-ui';
import { formatGroupLabel, useI18n } from '@mirage/shared-util-i18n';

export interface EnvironmentDetailsPanelProps {
  readonly env: ChromeEnvironment | null;
  readonly open: boolean;
  readonly overlay: boolean;
  readonly groups: readonly string[];
  readonly managedProxies: readonly ManagedProxy[];
  readonly hasFingerprintKernel: boolean;
  readonly onClose: () => void;
  readonly onLaunch: () => void;
  readonly onStop: () => void;
  readonly onSave: (data: Partial<ChromeEnvironment>) => Promise<void>;
  readonly onRegenerateFingerprint: () => void;
  readonly onOpenCookies: () => void;
  readonly onOpenTyping: () => void;
  readonly onInspectHealth: () => void;
  readonly onInspectProxyLogs: (proxyId: string) => void;
  readonly onDelete: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function EnvironmentDetailsPanel({
  env,
  open,
  overlay,
  groups,
  managedProxies,
  onClose,
  onLaunch,
  onStop,
  onSave,
  onRegenerateFingerprint,
  onOpenCookies,
  onOpenTyping,
  onInspectHealth,
  onInspectProxyLogs,
  onDelete,
}: EnvironmentDetailsPanelProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);

  const [name, setName] = useState('');
  const [groupName, setGroupName] = useState('默认分组');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [proxyId, setProxyId] = useState('');
  const [timezone, setTimezone] = useState('');
  const [language, setLanguage] = useState('');
  const [startupUrl, setStartupUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [storageStats, setStorageStats] =
    useState<EnvironmentStorageStats | null>(null);

  useEffect(() => {
    if (!env) return;
    setName(env.name);
    setGroupName(env.groupName || '默认分组');
    setTagsText((env.tags || []).join(', '));
    setNotes(env.notes || '');
    setProxyId(env.proxyId || '');
    setTimezone(env.timezone || '');
    setLanguage(env.language || '');
    setStartupUrl(env.startupUrl || '');
    setStorageStats(null);
    void environmentApi.getStorageStats(env.id).then((stats) => {
      if (stats) setStorageStats(stats);
    });
  }, [env]);

  if (!env) return null;

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        groupName,
        tags: normalizeEnvironmentTags(tagsText),
        notes,
        proxyId,
        browserEngine: 'fingerprint-chromium',
        timezone: timezone.trim() || undefined,
        language: language.trim() || undefined,
        startupUrl: startupUrl.trim() || undefined,
      });
      showNotification('success', t('环境设置已保存', 'Profile updated'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppDrawer
      open={open}
      mode={overlay ? 'overlay' : 'inline'}
      widthClassName="w-[368px] max-w-[94vw]"
      title={env.name}
      subtitle={formatGroupLabel(env.groupName, locale)}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            onPress={onDelete}
            className="ui-btn-danger h-8 rounded-chip px-3 text-ui-xs font-medium"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('移入回收站', 'Trash')}</span>
          </Button>
          <Button
            type="button"
            isDisabled={saving || !name.trim()}
            onPress={() => {
              void handleSave();
            }}
            className="ui-btn-primary h-8 rounded-chip px-4 text-ui-xs font-medium"
          >
            {saving ? t('保存中', 'Saving') : t('保存更改', 'Save')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div className="ui-card-muted flex flex-col gap-2.5 p-3">
          <div className="flex items-center justify-between">
            <StatusBadge
              label={
                env.isRunning
                  ? t('运行中', 'Running')
                  : t('已停止', 'Stopped')
              }
              tone={env.isRunning ? 'online' : 'neutral'}
              pulse={env.isRunning}
            />
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                onPress={onInspectHealth}
                className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{t('自检', 'Health')}</span>
              </Button>
              <Button
                type="button"
                onPress={env.isRunning ? onStop : onLaunch}
                className={
                  env.isRunning
                    ? 'ui-btn-danger h-7 rounded-chip px-2.5 text-ui-xs font-medium'
                    : 'ui-btn-primary h-7 rounded-chip px-2.5 text-ui-xs font-medium'
                }
              >
                {env.isRunning ? (
                  <Square className="h-3 w-3" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
                <span>{env.isRunning ? t('关闭', 'Stop') : t('启动', 'Launch')}</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onOpenCookies}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-surface px-2 text-ui-xs text-ink-secondary hover:bg-surface-hover hover:text-ink"
            >
              <Cookie className="h-3.5 w-3.5" />
              <span>Cookie</span>
            </button>
            <button
              type="button"
              disabled={!env.isRunning}
              onClick={onOpenTyping}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-surface px-2 text-ui-xs text-ink-secondary hover:bg-surface-hover hover:text-ink disabled:opacity-40"
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>{t('拟人输入', 'Type')}</span>
            </button>
            {env.proxyId ? (
              <button
                type="button"
                onClick={() => onInspectProxyLogs(env.proxyId as string)}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-surface px-2 text-ui-xs text-ink-secondary hover:bg-surface-hover hover:text-ink"
              >
                <ScrollText className="h-3.5 w-3.5" />
                <span>{t('代理日志', 'Proxy logs')}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                void environmentApi.openDataDir(env.id);
              }}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip bg-surface px-2 text-ui-xs text-ink-secondary hover:bg-surface-hover hover:text-ink"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{t('打开目录', 'Folder')}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('环境名称', 'Profile name')}
            </label>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="ui-input h-8 w-full px-3 text-ui-xs"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('分组', 'Group')}
            </label>
            <select
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              className="ui-input h-8 w-full px-2.5 text-ui-xs"
            >
              {Array.from(new Set(['默认分组', ...groups])).map((g) => (
                <option key={g} value={g}>
                  {formatGroupLabel(g, locale)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('绑定代理', 'Bound proxy')}
            </label>
            <select
              value={proxyId}
              disabled={env.isRunning}
              onChange={(event) => setProxyId(event.target.value)}
              className="ui-input h-8 w-full px-2.5 text-ui-xs disabled:opacity-50"
            >
              <option value="">{t('不绑定代理', 'No proxy')}</option>
              {managedProxies.map((proxy) => (
                <option key={proxy.id} value={proxy.id}>
                  {formatProxyDisplayName(proxy, t)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('标签（逗号分隔）', 'Tags (comma separated)')}
            </label>
            <input
              type="text"
              value={tagsText}
              onChange={(event) => setTagsText(event.target.value)}
              className="ui-input h-8 w-full px-3 text-ui-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label className="text-ui-xs font-medium text-ink-secondary">
                {t('时区（留空自动）', 'Timezone')}
              </label>
              <input
                type="text"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
                placeholder="America/New_York"
                className="ui-input h-8 w-full px-2.5 text-ui-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-ui-xs font-medium text-ink-secondary">
                {t('语言', 'Language')}
              </label>
              <input
                type="text"
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
                placeholder="en-US"
                className="ui-input h-8 w-full px-2.5 text-ui-xs"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('启动页 URL', 'Startup URL')}
            </label>
            <input
              type="url"
              value={startupUrl}
              onChange={(event) => setStartupUrl(event.target.value)}
              placeholder="https://..."
              className="ui-input h-8 w-full px-3 text-ui-xs"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('备注', 'Notes')}
            </label>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              className="ui-input w-full resize-y px-3 py-2 text-ui-xs"
            />
          </div>
        </div>

        <div className="ui-card-muted flex items-center justify-between gap-2 p-3 text-ui-xs">
          <div className="min-w-0">
            <div className="font-semibold text-ink">
              {t('指纹种子', 'Fingerprint seed')}
            </div>
            <div className="truncate font-mono text-ink-muted">
              {env.fingerprintConfig?.seed ?? '—'}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            isDisabled={env.isRunning}
            onPress={onRegenerateFingerprint}
            className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
          >
            <Fingerprint className="h-3.5 w-3.5" />
            <span>{t('重置', 'Regenerate')}</span>
          </Button>
        </div>

        {storageStats ? (
          <div className="ui-card-muted flex items-center justify-between gap-2 p-3 text-ui-xs">
            <div>
              <div className="font-semibold text-ink">
                {t('本地数据', 'Local storage')}
              </div>
              <div className="text-ink-muted">
                {t(
                  `总计 ${formatBytes(storageStats.totalBytes)} · 缓存 ${formatBytes(storageStats.cacheBytes)}`,
                  `Total ${formatBytes(storageStats.totalBytes)} · Cache ${formatBytes(storageStats.cacheBytes)}`
                )}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              isDisabled={env.isRunning}
              onPress={() => {
                void environmentApi.clearCache(env.id).then((res) => {
                  showNotification(
                    'success',
                    t(
                      `已释放 ${formatBytes(res.freedBytes)} 缓存`,
                      `Freed ${formatBytes(res.freedBytes)}`
                    )
                  );
                });
              }}
              className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
            >
              {t('清缓存', 'Clear cache')}
            </Button>
          </div>
        ) : null}
      </div>
    </AppDrawer>
  );
}
