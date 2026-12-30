import { useEffect, useMemo, useRef } from 'react';
import {
  formatProxyDisplayName,
  type LogLevelFilter,
  type LogScope,
  type ManagedProxy,
  type ProxyLog,
} from '@mirage/shared-util-domain';
import { AppSelect, StatusBadge, cn } from '@mirage/shared-ui';
import { translateBackendMessage, useI18n } from '@mirage/shared-util-i18n';

export interface ProxyTrafficConsoleProps {
  readonly proxies: readonly ManagedProxy[];
  readonly scopeLabel: string;
  readonly hasTarget: boolean;
  readonly emptyMessage?: string;
  readonly errorMessage?: string;
  readonly scope: LogScope;
  readonly onScopeChange: (scope: LogScope) => void;
  readonly level: LogLevelFilter;
  readonly search: string;
  readonly logs: readonly ProxyLog[];
  readonly followLatest: boolean;
  readonly jumpToErrorTick?: number;
}

export function ProxyTrafficConsole({
  proxies,
  scopeLabel,
  hasTarget,
  emptyMessage,
  errorMessage,
  scope,
  onScopeChange,
  level,
  search,
  logs,
  followLatest,
  jumpToErrorTick = 0,
}: ProxyTrafficConsoleProps) {
  const { locale, t } = useI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const proxyNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const proxy of proxies) {
      map.set(proxy.id, formatProxyDisplayName(proxy, t));
    }
    return map;
  }, [proxies, t]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (level === 'error' && entry.level !== 'error') {
        return false;
      }
      if (!keyword) return true;
      const pName = proxyNames.get(entry.proxyId) || '';
      return `${entry.message} ${pName}`.toLowerCase().includes(keyword);
    });
  }, [logs, level, search, proxyNames]);

  useEffect(() => {
    if (!followLatest) return;
    const node = scrollRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [filtered.length, followLatest]);

  useEffect(() => {
    if (jumpToErrorTick <= 0) return;
    const node = scrollRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [jumpToErrorTick]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line-subtle px-3 py-1.5">
        <AppSelect
          ariaLabel={t('代理日志范围', 'Proxy log scope')}
          value={scope}
          className="w-auto max-w-[220px] min-w-[136px]"
          triggerClassName="h-6 min-h-6 rounded-chip bg-surface px-2 text-ui-xs"
          options={[
            { value: '__selected__', label: t('跟随当前选择', 'Follow selected') },
            { value: '__all__', label: t('全部代理', 'All proxies') },
            ...proxies.map((proxy) => ({
              value: proxy.id,
              label: formatProxyDisplayName(proxy, t),
            })),
          ]}
          onChange={onScopeChange}
        />
        <span className="truncate text-ui-xs text-ink-muted">{scopeLabel}</span>
      </div>

      {errorMessage ? (
        <div className="m-2 rounded-chip bg-danger-bg px-3 py-2 text-ui-xs text-danger">
          {errorMessage}
        </div>
      ) : null}

      {!hasTarget ? (
        <div className="flex flex-1 items-center justify-center p-6 text-ui-xs text-ink-muted">
          {emptyMessage ||
            t('请选择代理或环境以查看实时流量日志', 'Select a proxy or profile to view live traffic logs')}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6 text-ui-xs text-ink-muted">
          {t('暂无实时流量日志', 'No live traffic entries yet')}
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-2 py-1 font-mono text-[12px]"
        >
          {filtered.map((entry, idx) => (
            <div
              key={`${entry.time}-${idx}`}
              className="flex items-start gap-2 border-b border-line-subtle px-2 py-1 hover:bg-surface-muted/60"
            >
              <span className="w-[62px] shrink-0 text-ink-subtle tabular-nums">
                {new Date(entry.time).toLocaleTimeString([], {
                  hour12: false,
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
              <StatusBadge
                label={entry.level.toUpperCase()}
                tone={entry.level === 'error' ? 'danger' : 'info'}
                dot={false}
                className="h-4 shrink-0 px-1.5 text-[10px]"
              />
              {proxyNames.get(entry.proxyId) ? (
                <span className="shrink-0 text-[11px] font-medium text-ink-secondary">
                  [{proxyNames.get(entry.proxyId)}]
                </span>
              ) : null}
              <span
                className={cn(
                  'min-w-0 flex-1 break-words leading-relaxed text-ink',
                  entry.level === 'error' && 'text-danger'
                )}
              >
                {translateBackendMessage(entry.message, locale)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
