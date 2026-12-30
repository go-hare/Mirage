import { ExternalLink, RefreshCw } from 'lucide-react';
import { systemApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useSettingsStore } from '@mirage/settings-data-access';
import { Button, MirageLogo } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export function AboutSettingsPanel() {
  const { locale, t } = useI18n();
  const appVersion = useSettingsStore((s) => s.appVersion);
  const showNotification = useNotificationStore((s) => s.showNotification);

  const handleCheckUpdate = async () => {
    try {
      const info = await systemApi.checkUpdate();
      if (!info) return;
      showNotification(
        'info',
        info.hasUpdate
          ? t(`发现新版本 ${info.latestVersion}`, `Update available: ${info.latestVersion}`)
          : t('当前已是最新版本', 'You are up to date')
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <section className="ui-card-muted flex items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3.5">
          <MirageLogo className="h-12 w-12 shrink-0" />
          <div>
            <h3 className="text-ui-lg font-semibold text-ink">Mirage</h3>
            <p className="text-ui-xs text-ink-muted">
              v{appVersion} · AGPL-3.0
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          onPress={() => {
            void handleCheckUpdate();
          }}
          className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs font-medium"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{t('检查更新', 'Check updates')}</span>
        </Button>
      </section>

      <section className="ui-card-muted flex flex-col gap-2 p-4 text-ui-xs text-ink-secondary">
        <p>
          {t(
            '本地优先的多账号隔离指纹浏览器，支持双引擎无 Hook 隔离、Fail-Closed 代理隧道与 Guarded CDP。',
            'Local-first anti-detect browser with dual-engine native stealth, Fail-Closed proxy tunnels, and Guarded CDP.'
          )}
        </p>
        <div>
          <button
            type="button"
            onClick={() => {
              void systemApi.openExternal('https://github.com/go-hare/Mirage');
            }}
            className="inline-flex cursor-pointer items-center gap-1 font-medium text-brand-violet hover:underline"
          >
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </section>
    </div>
  );
}
