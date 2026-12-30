import { useState } from 'react';
import { Download, FolderOpen, RefreshCw, Trash2 } from 'lucide-react';
import { kernelApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useSettingsStore } from '@mirage/settings-data-access';
import { Button, StatusBadge } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export function ComponentsSettingsPanel() {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const kernelStatus = useSettingsStore((s) => s.kernelStatus);
  const kernelProgress = useSettingsStore((s) => s.kernelProgress);
  const setKernelStatus = useSettingsStore((s) => s.setKernelStatus);
  const [busy, setBusy] = useState('');

  const activeProgress =
    kernelProgress &&
    kernelProgress.stage !== 'done' &&
    kernelProgress.stage !== 'error'
      ? kernelProgress
      : null;

  const formatStage = (stage: string) => {
    if (locale !== 'zh-CN') return stage;
    if (stage === 'downloading') return '下载中';
    if (stage === 'verifying') return '校验中';
    if (stage === 'extracting') return '解压中';
    return stage;
  };

  const runAction = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-ui-base font-semibold text-ink">
              fingerprint-chromium
            </h3>
            <p className="text-ui-xs text-ink-muted">
              {t(
                'C++ 原生指纹隔离内核，从官方 Release 下载并校验 SHA-256。',
                'Native C++ fingerprint kernel downloaded with official SHA-256 verification.'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              isDisabled={Boolean(busy)}
              onPress={() => {
                void runAction('fp-refresh', async () => {
                  setKernelStatus(await kernelApi.refreshReleases());
                });
              }}
              className="ui-btn-secondary h-8 rounded-chip px-2.5 text-ui-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('刷新版本', 'Refresh')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              onPress={() => {
                void kernelApi.openDir('fingerprint-chromium');
              }}
              className="ui-btn-secondary h-8 rounded-chip px-2.5 text-ui-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{t('目录', 'Folder')}</span>
            </Button>
          </div>
        </div>

        {activeProgress &&
        activeProgress.target !== 'sing-box' &&
        activeProgress.target !== 'camoufox' ? (
          <div className="rounded-chip bg-brand-violet-soft px-3 py-2 text-ui-xs text-brand-violet">
            {activeProgress.version} · {formatStage(activeProgress.stage)} ({activeProgress.percent}%)
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          {(kernelStatus?.installedKernels ?? []).map((item) => {
            const active = kernelStatus?.activeKernelId === item.id;
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-chip bg-surface px-3 py-2 text-ui-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium text-ink">{item.version}</span>
                  {active ? (
                    <StatusBadge label={t('当前启用', 'Active')} tone="online" />
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {!active ? (
                    <Button
                      type="button"
                      variant="ghost"
                      isDisabled={Boolean(busy)}
                      onPress={() => {
                        void runAction(`fp-use-${item.id}`, async () => {
                          setKernelStatus(await kernelApi.setActive(item.id));
                        });
                      }}
                      className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
                    >
                      {t('启用', 'Use')}
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={t('删除内核', 'Remove kernel')}
                    onClick={() => {
                      void runAction(`fp-rm-${item.id}`, async () => {
                        setKernelStatus(await kernelApi.remove(item.id));
                      });
                    }}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-danger-bg hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {(kernelStatus?.availableReleases ?? []).slice(0, 3).map((rel) => (
          <div
            key={rel.version}
            className="flex items-center justify-between gap-2 rounded-chip border border-line bg-surface/70 px-3 py-2 text-ui-xs"
          >
            <span className="font-medium text-ink">
              {rel.name || rel.version}
            </span>
            <Button
              type="button"
              isDisabled={Boolean(busy)}
              onPress={() => {
                void runAction(`fp-dl-${rel.version}`, async () => {
                  const res = await kernelApi.download(rel.version);
                  setKernelStatus(res.status);
                  showNotification(
                    'success',
                    t('指纹内核安装完成', 'Fingerprint kernel installed')
                  );
                });
              }}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] bg-[#2563EB] px-2.5 text-ui-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#1D4ED8] disabled:opacity-55"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('下载安装', 'Install')}</span>
            </Button>
          </div>
        ))}
      </section>

      <section className="ui-card-muted flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-ui-base font-semibold text-ink">
                Camoufox (Firefox)
              </h3>
              <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                {t('可选', 'Optional')}
              </span>
            </div>
            <p className="text-ui-xs text-ink-muted">
              {t(
                'Firefox 159 C++ 原生抗指纹内核（Camoucat 官方 Release · 默认不下载，约 1.29 GB，下载后可在环境中切换）。',
                'Firefox 159 native C++ anti-fingerprint kernel (Camoucat official release · not downloaded by default, ~1.29 GB).'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              isDisabled={Boolean(busy)}
              onPress={() => {
                void runAction('cf-refresh', async () => {
                  setKernelStatus(await kernelApi.refreshCamoufoxReleases());
                });
              }}
              className="ui-btn-secondary h-8 rounded-chip px-2.5 text-ui-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('刷新版本', 'Refresh')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              onPress={() => {
                void kernelApi.openDir('camoufox');
              }}
              className="ui-btn-secondary h-8 rounded-chip px-2.5 text-ui-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{t('目录', 'Folder')}</span>
            </Button>
          </div>
        </div>

        {activeProgress?.target === 'camoufox' ? (
          <div className="flex items-center justify-between gap-2 rounded-chip bg-brand-violet-soft px-3 py-2 text-ui-xs text-brand-violet">
            <span>
              {activeProgress.version} · {formatStage(activeProgress.stage)} ({activeProgress.percent}%)
            </span>
            {activeProgress.stage === 'downloading' ? (
              <button
                type="button"
                onClick={() => {
                  void kernelApi.cancelDownload('camoufox');
                }}
                className="cursor-pointer font-medium underline"
              >
                {t('取消', 'Cancel')}
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          {(kernelStatus?.installedCamoufox ?? []).map((item) => {
            const active = kernelStatus?.activeCamoufoxId === item.id;
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-chip bg-surface px-3 py-2 text-ui-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium text-ink">{item.version}</span>
                  {active ? (
                    <StatusBadge label={t('当前启用', 'Active')} tone="online" />
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {!active ? (
                    <Button
                      type="button"
                      variant="ghost"
                      isDisabled={Boolean(busy)}
                      onPress={() => {
                        void runAction(`cf-use-${item.id}`, async () => {
                          setKernelStatus(
                            await kernelApi.setActiveCamoufox(item.id)
                          );
                        });
                      }}
                      className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
                    >
                      {t('启用', 'Use')}
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={t('删除内核', 'Remove kernel')}
                    onClick={() => {
                      void runAction(`cf-rm-${item.id}`, async () => {
                        setKernelStatus(
                          await kernelApi.removeCamoufox(item.id)
                        );
                      });
                    }}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-danger-bg hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {(kernelStatus?.availableCamoufoxReleases ?? []).slice(0, 2).map((rel) => (
          <div
            key={rel.version}
            className="flex items-center justify-between gap-2 rounded-chip border border-line bg-surface/70 px-3 py-2 text-ui-xs"
          >
            <span className="font-medium text-ink">
              {rel.name || rel.version}
            </span>
            <Button
              type="button"
              isDisabled={Boolean(busy)}
              onPress={() => {
                void runAction(`cf-dl-${rel.version}`, async () => {
                  const res = await kernelApi.downloadCamoufox(rel.version);
                  setKernelStatus(res.status);
                  showNotification(
                    'success',
                    t('Camoufox 内核安装完成', 'Camoufox kernel installed')
                  );
                });
              }}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] bg-[#2563EB] px-2.5 text-ui-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#1D4ED8] disabled:opacity-55"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('下载安装', 'Install')}</span>
            </Button>
          </div>
        ))}
      </section>
    </div>
  );
}
