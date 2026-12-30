import {
  Activity,
  Code2,
  Edit3,
  Link2,
  Play,
  RefreshCw,
  ScrollText,
  Square,
  Trash2,
} from 'lucide-react';
import {
  formatIpVersionLabel,
  formatProxyDisplayName,
  type ChromeEnvironment,
  type ManagedProxy,
} from '@mirage/shared-util-domain';
import { AppDrawer, Button, StatusBadge } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface ProxyDetailsPanelProps {
  readonly proxy: ManagedProxy | null;
  readonly open: boolean;
  readonly overlay: boolean;
  readonly busy: boolean;
  readonly checkingExit: boolean;
  readonly boundEnvironments: readonly ChromeEnvironment[];
  readonly onClose: () => void;
  readonly onStart: () => void;
  readonly onStop: () => void;
  readonly onCheckExit: () => void;
  readonly onRotateIp: () => void;
  readonly onInspectConfig: () => void;
  readonly onInspectLogs: () => void;
  readonly onAssign: () => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}

export function ProxyDetailsPanel({
  proxy,
  open,
  overlay,
  busy,
  checkingExit,
  boundEnvironments,
  onClose,
  onStart,
  onStop,
  onCheckExit,
  onRotateIp,
  onInspectConfig,
  onInspectLogs,
  onAssign,
  onEdit,
  onDelete,
}: ProxyDetailsPanelProps) {
  const { t } = useI18n();
  if (!proxy) return null;

  const isRunning = proxy.status === 'running';
  const displayName = formatProxyDisplayName(proxy, t);

  return (
    <AppDrawer
      open={open}
      mode={overlay ? 'overlay' : 'inline'}
      widthClassName="w-[348px] max-w-[92vw]"
      title={displayName}
      subtitle={
        proxy.localAddress ||
        (proxy.host ? `${proxy.host}:${proxy.port}` : proxy.protocol)
      }
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            onPress={onEdit}
            className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs font-medium"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>{t('编辑', 'Edit')}</span>
          </Button>
          {!proxy.isBuiltin ? (
            <Button
              type="button"
              variant="ghost"
              onPress={onDelete}
              className="ui-btn-danger h-8 rounded-chip px-3 text-ui-xs font-medium"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('删除', 'Delete')}</span>
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="ui-card-muted flex flex-col gap-3 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-ui-xs text-ink-muted">
              {t('服务状态', 'Service status')}
            </span>
            <StatusBadge
              label={
                isRunning
                  ? t('运行中', 'Running')
                  : proxy.status === 'error'
                    ? t('异常', 'Error')
                    : t('已停止', 'Stopped')
              }
              tone={
                isRunning
                  ? 'online'
                  : proxy.status === 'error'
                    ? 'danger'
                    : 'neutral'
              }
              pulse={isRunning}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              isDisabled={busy}
              onPress={isRunning ? onStop : onStart}
              className={
                isRunning
                  ? 'ui-btn-danger h-8 rounded-chip px-3 text-ui-xs font-medium'
                  : 'ui-btn-primary h-8 rounded-chip px-3 text-ui-xs font-medium'
              }
            >
              {isRunning ? (
                <Square className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{isRunning ? t('停止', 'Stop') : t('启动', 'Start')}</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              isDisabled={busy || checkingExit}
              onPress={onCheckExit}
              className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs font-medium"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>
                {checkingExit
                  ? t('检测中', 'Checking')
                  : t('检测出口', 'Check exit')}
              </span>
            </Button>

            {proxy.hasRotationUrl ? (
              <Button
                type="button"
                variant="ghost"
                isDisabled={busy}
                onPress={onRotateIp}
                className="ui-btn-secondary h-8 rounded-chip px-3 text-ui-xs font-medium"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('换 IP', 'Rotate IP')}</span>
              </Button>
            ) : null}
          </div>

          {proxy.lastError ? (
            <div className="rounded-chip bg-danger-bg px-2.5 py-2 text-ui-xs text-danger">
              {proxy.lastError}
            </div>
          ) : null}
        </div>

        <div className="ui-card-muted flex flex-col gap-2 p-3.5 text-ui-xs">
          <div className="font-semibold text-ink">
            {t('出口与协议信息', 'Exit and protocol')}
          </div>
          <div className="grid grid-cols-[80px_1fr] gap-y-1.5 text-ink-secondary">
            <span className="text-ink-muted">{t('协议类型', 'Protocol')}</span>
            <span className="font-medium text-ink uppercase">
              {proxy.protocol || proxy.mode}
            </span>
            <span className="text-ink-muted">{t('IP 协议', 'IP mode')}</span>
            <span className="text-ink">
              {formatIpVersionLabel(proxy.ipVersion, t)}
            </span>
            <span className="text-ink-muted">{t('出口 IP', 'Exit IP')}</span>
            <span className="font-mono text-ink">
              {proxy.exitInfo?.ip || t('尚未检测', 'Not checked')}
            </span>
            <span className="text-ink-muted">{t('地区城市', 'Location')}</span>
            <span className="text-ink">
              {[proxy.exitInfo?.country, proxy.exitInfo?.region, proxy.exitInfo?.city]
                .filter(Boolean)
                .join(' · ') || '—'}
            </span>
            <span className="text-ink-muted">{t('探测延迟', 'Latency')}</span>
            <span className="text-ink tabular-nums">
              {proxy.exitInfo?.latencyMs
                ? `${proxy.exitInfo.latencyMs} ms`
                : '—'}
            </span>
          </div>
        </div>

        <div className="ui-card-muted flex flex-col gap-2 p-3.5 text-ui-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">
              {t('已绑定环境', 'Bound profiles')} ({boundEnvironments.length})
            </span>
            <button
              type="button"
              onClick={onAssign}
              className="inline-flex cursor-pointer items-center gap-1 rounded-chip px-2 py-1 text-ui-xs font-medium text-brand-violet hover:bg-brand-violet-soft"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{t('分配', 'Assign')}</span>
            </button>
          </div>
          {boundEnvironments.length === 0 ? (
            <p className="text-ink-muted">
              {t('暂无环境绑定此代理', 'No profiles bound yet')}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {boundEnvironments.map((env) => (
                <div
                  key={env.id}
                  className="flex items-center justify-between rounded-chip bg-surface/80 px-2.5 py-1.5"
                >
                  <span className="truncate font-medium text-ink">
                    {env.name}
                  </span>
                  <StatusBadge
                    label={env.isRunning ? t('运行', 'On') : t('停止', 'Off')}
                    tone={env.isRunning ? 'online' : 'neutral'}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            onPress={onInspectConfig}
            className="ui-btn-secondary h-8 flex-1 rounded-chip text-ui-xs font-medium"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{t('查看配置', 'View config')}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            onPress={onInspectLogs}
            className="ui-btn-secondary h-8 flex-1 rounded-chip text-ui-xs font-medium"
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span>{t('运行日志', 'Runtime logs')}</span>
          </Button>
        </div>
      </div>
    </AppDrawer>
  );
}
