import { AppModal, Button, StatusBadge } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface InitialSetupDialogProps {
  readonly open: boolean;
  readonly dataDirectory: string;
  readonly singboxReady: boolean;
  readonly fingerprintReady: boolean;
  readonly onComplete: () => Promise<void>;
  readonly onOpenComponents: () => void;
}

export function InitialSetupDialog({
  open,
  dataDirectory,
  singboxReady,
  fingerprintReady,
  onComplete,
  onOpenComponents,
}: InitialSetupDialogProps) {
  const { t } = useI18n();

  return (
    <AppModal
      isOpen={open}
      onOpenChange={() => undefined}
      title={t('欢迎使用 Mirage', 'Welcome to Mirage')}
      description={t(
        '所有环境、指纹种子与代理凭据均仅保存在本机。',
        'All profiles, fingerprint seeds, and proxy credentials stay on this machine.'
      )}
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onPress={onOpenComponents}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('前往组件中心', 'Open Components')}
          </Button>
          <Button
            type="button"
            onPress={() => {
              void onComplete();
            }}
            className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('开始使用', 'Get started')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-ui-xs">
        <div className="ui-card-muted p-3">
          <div className="font-semibold text-ink">
            {t('数据目录', 'Data directory')}
          </div>
          <div className="mt-1 break-all font-mono text-ink-muted">
            {dataDirectory || t('默认用户目录', 'Default user directory')}
          </div>
        </div>

        <div className="ui-card-muted flex items-center justify-between p-3">
          <span className="font-medium text-ink">sing-box</span>
          <StatusBadge
            label={singboxReady ? t('已内置', 'Built-in') : t('未就绪', 'Missing')}
            tone={singboxReady ? 'online' : 'warn'}
          />
        </div>

        <div className="ui-card-muted flex items-center justify-between p-3">
          <span className="font-medium text-ink">fingerprint-chromium</span>
          <StatusBadge
            label={fingerprintReady ? t('已安装', 'Installed') : t('待安装', 'Not installed')}
            tone={fingerprintReady ? 'online' : 'warn'}
          />
        </div>
      </div>
    </AppModal>
  );
}
