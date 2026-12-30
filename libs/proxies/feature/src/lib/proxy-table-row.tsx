import {
  Activity,
  Edit3,
  MoreHorizontal,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import {
  formatProxyDisplayName,
  type ManagedProxy,
} from '@mirage/shared-util-domain';
import { AppDropdown, ProtocolBadge, StatusBadge, cn } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface ProxyTableRowProps {
  readonly proxy: ManagedProxy;
  readonly selected: boolean;
  readonly checked: boolean;
  readonly busy: boolean;
  readonly checkingExit: boolean;
  readonly boundCount: number;
  readonly onSelect: () => void;
  readonly onToggleCheck: () => void;
  readonly onContextMenu: (x: number, y: number) => void;
  readonly onStart: () => void;
  readonly onStop: () => void;
  readonly onCheckExit: () => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}

export function ProxyTableRow({
  proxy,
  selected,
  checked,
  busy,
  checkingExit,
  boundCount,
  onSelect,
  onToggleCheck,
  onContextMenu,
  onStart,
  onStop,
  onCheckExit,
  onEdit,
  onDelete,
}: ProxyTableRowProps) {
  const { t } = useI18n();
  const isRunning = proxy.status === 'running';
  const displayName = formatProxyDisplayName(proxy, t);

  const statusTone =
    proxy.status === 'running'
      ? 'online'
      : proxy.status === 'error'
        ? 'danger'
        : 'neutral';
  const statusLabel =
    proxy.status === 'running'
      ? t('运行中', 'Running')
      : proxy.status === 'error'
        ? t('异常', 'Error')
        : t('已停止', 'Stopped');

  const exitLabel = checkingExit
    ? t('检测中', 'Checking')
    : proxy.exitInfo?.ip
      ? [proxy.exitInfo.ip, proxy.exitInfo.countryCode]
          .filter(Boolean)
          .join(' · ')
      : t('未检测', 'Unchecked');

  return (
    <div
      role="row"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(event.clientX, event.clientY);
      }}
      className={cn(
        'grid cursor-pointer grid-cols-[36px_minmax(180px,1.4fr)_110px_minmax(140px,1fr)_96px_112px] items-center gap-2 border-b border-line-subtle px-4 py-2.5 text-ui transition-colors outline-none',
        selected
          ? 'bg-brand-violet-soft/60'
          : 'hover:bg-surface-muted/70'
      )}
    >
      <div
        className="flex items-center justify-center"
        onClick={(event) => event.stopPropagation()}
      >
        <input
          type="checkbox"
          disabled={Boolean(proxy.isBuiltin)}
          checked={checked}
          onChange={onToggleCheck}
          aria-label={t(`选择 ${displayName}`, `Select ${displayName}`)}
          className="h-3.5 w-3.5 rounded accent-brand-violet"
        />
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-ink">{displayName}</span>
          {proxy.isBuiltin ? (
            <span className="shrink-0 rounded-full bg-status-info-bg px-1.5 py-0.5 text-[10px] font-medium text-status-info-ink">
              {t('内置', 'Builtin')}
            </span>
          ) : null}
          {boundCount > 0 ? (
            <span className="shrink-0 rounded-full bg-surface-subtle px-1.5 py-0.5 text-[10px] text-ink-secondary">
              {boundCount}
            </span>
          ) : null}
        </div>
        <p className="truncate text-ui-xs text-ink-muted">
          {proxy.mode === 'direct'
            ? proxy.activeInterfaceName ||
              proxy.interfaceName ||
              t('默认网卡', 'Default interface')
            : proxy.host
              ? `${proxy.host}:${proxy.port}`
              : proxy.localAddress || t('托管节点', 'Managed outbound')}
        </p>
      </div>

      <div className="min-w-0">
        <ProtocolBadge protocol={proxy.protocol || proxy.mode} />
      </div>

      <div className="min-w-0">
        <div className="truncate font-mono text-ui-xs text-ink">
          {exitLabel}
        </div>
        {proxy.exitInfo?.latencyMs ? (
          <div className="text-[11px] text-ink-subtle tabular-nums">
            {proxy.exitInfo.latencyMs} ms
          </div>
        ) : null}
      </div>

      <div>
        <StatusBadge label={statusLabel} tone={statusTone} pulse={isRunning} />
      </div>

      <div
        className="flex items-center justify-end gap-1"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          disabled={busy}
          aria-label={isRunning ? t('停止代理', 'Stop proxy') : t('启动代理', 'Start proxy')}
          onClick={isRunning ? onStop : onStart}
          className={cn(
            'flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip transition-colors disabled:opacity-40',
            isRunning
              ? 'text-danger hover:bg-danger-bg'
              : 'text-status-online hover:bg-status-online-bg'
          )}
        >
          {isRunning ? (
            <Square className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          disabled={busy || checkingExit}
          aria-label={t('检测出口', 'Check exit IP')}
          onClick={onCheckExit}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-40"
        >
          <Activity className="h-3.5 w-3.5" />
        </button>

        <AppDropdown
          ariaLabel={t('更多代理操作', 'More proxy actions')}
          trigger={
            <span className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink">
              <MoreHorizontal className="h-4 w-4" />
            </span>
          }
          items={[
            {
              id: 'edit',
              label: t('编辑代理', 'Edit proxy'),
              icon: <Edit3 className="h-3.5 w-3.5" />,
              onAction: onEdit,
            },
            ...(proxy.isBuiltin
              ? []
              : [
                  {
                    id: 'delete',
                    label: t('删除代理', 'Delete proxy'),
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    destructive: true,
                    onAction: onDelete,
                  },
                ]),
          ]}
        />
      </div>
    </div>
  );
}
