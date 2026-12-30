import { AlertCircle, Terminal } from 'lucide-react';
import type { ProxyCoreInfo } from '@mirage/shared-util-domain';
import { StatusBadge, cn } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface StatusBarProps {
  readonly selectionLabel: string;
  readonly coreInfo: ProxyCoreInfo | null;
  readonly logOpen: boolean;
  readonly errorCount: number;
  readonly appVersion: string;
  readonly onToggleLog: () => void;
  readonly onJumpToError: () => void;
}

export function StatusBar({
  selectionLabel,
  coreInfo,
  logOpen,
  errorCount,
  appVersion,
  onToggleLog,
  onJumpToError,
}: StatusBarProps) {
  const { t } = useI18n();

  return (
    <footer className="flex h-8 shrink-0 items-center justify-between gap-3 border-t border-line bg-surface/80 px-4 text-[11.5px] text-ink-muted backdrop-blur-md">
      <div className="flex min-w-0 items-center gap-3">
        <span className="truncate text-ink-secondary">{selectionLabel}</span>
        <StatusBadge
          label={
            coreInfo?.available
              ? `sing-box ${coreInfo.version || t('就绪', 'ready')}`
              : t('sing-box 未安装', 'sing-box missing')
          }
          tone={coreInfo?.available ? 'online' : 'warn'}
          className="h-4 px-2 text-[10.5px]"
        />
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {errorCount > 0 ? (
          <button
            type="button"
            onClick={onJumpToError}
            className="inline-flex h-5 cursor-pointer items-center gap-1 rounded-full bg-danger-bg px-2 text-[10.5px] font-medium text-danger"
          >
            <AlertCircle className="h-3 w-3" />
            <span>{errorCount}</span>
          </button>
        ) : null}

        <button
          type="button"
          aria-pressed={logOpen}
          onClick={onToggleLog}
          className={cn(
            'inline-flex h-5 cursor-pointer items-center gap-1 rounded-chip px-2 text-[11px] font-medium transition-colors',
            logOpen
              ? 'bg-brand-violet-soft text-brand-violet'
              : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
          )}
        >
          <Terminal className="h-3 w-3" />
          <span>{t('日志', 'Logs')}</span>
        </button>

        <span className="text-ink-subtle tabular-nums">v{appVersion}</span>
      </div>
    </footer>
  );
}
