import { Copy, Eye, EyeOff } from 'lucide-react';
import type { ProxyConfigView } from '@mirage/shared-util-domain';
import { AppDrawer, Button } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface ProxyConfigDrawerProps {
  readonly open: boolean;
  readonly loading: boolean;
  readonly error: string;
  readonly configView: ProxyConfigView | null;
  readonly onToggleReveal: () => void;
  readonly onCopy: () => void;
  readonly onClose: () => void;
}

export function ProxyConfigDrawer({
  open,
  loading,
  error,
  configView,
  onToggleReveal,
  onCopy,
  onClose,
}: ProxyConfigDrawerProps) {
  const { t } = useI18n();

  return (
    <AppDrawer
      open={open}
      mode="overlay"
      widthClassName="w-[520px] max-w-[94vw]"
      title={t('托管代理配置', 'Managed proxy config')}
      subtitle={
        configView
          ? `sing-box ${configView.coreVersion || ''}`.trim()
          : t('只读配置视图', 'Read-only config view')
      }
      onClose={onClose}
      headerActions={
        configView ? (
          <>
            <Button
              type="button"
              variant="ghost"
              onPress={onToggleReveal}
              className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
            >
              {configView.redacted ? (
                <Eye className="h-3.5 w-3.5" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              <span>
                {configView.redacted
                  ? t('显示凭据', 'Reveal')
                  : t('隐藏凭据', 'Mask')}
              </span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              onPress={onCopy}
              className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{t('复制', 'Copy')}</span>
            </Button>
          </>
        ) : null
      }
    >
      {loading ? (
        <div className="py-10 text-center text-ui-xs text-ink-muted">
          {t('正在加载配置', 'Loading configuration')}
        </div>
      ) : error ? (
        <div className="rounded-chip bg-danger-bg px-3 py-2 text-ui-xs text-danger">
          {error}
        </div>
      ) : configView ? (
        <pre className="overflow-x-auto rounded-card border border-line bg-surface-muted p-3.5 font-mono text-[12px] leading-relaxed text-ink">
          {configView.json}
        </pre>
      ) : null}
    </AppDrawer>
  );
}
