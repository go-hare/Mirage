import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AppLog, LogLevelFilter } from '@mirage/shared-util-domain';
import { StatusBadge, cn } from '@mirage/shared-ui';
import { translateBackendMessage, useI18n } from '@mirage/shared-util-i18n';

export interface AuditLogListProps {
  readonly entries: readonly AppLog[];
  readonly search: string;
  readonly level: LogLevelFilter;
  readonly category: string;
  readonly loading: boolean;
}

function levelTone(level: AppLog['level']) {
  if (level === 'error') return 'danger' as const;
  if (level === 'warn') return 'warn' as const;
  if (level === 'info') return 'info' as const;
  return 'neutral' as const;
}

function formatLogTime(entry: AppLog): string {
  const raw = entry.time;
  if (!raw) return '--:--:--';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return String(raw).slice(0, 19);
  return date.toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function AuditLogList({
  entries,
  search,
  level,
  category,
  loading,
}: AuditLogListProps) {
  const { locale, t } = useI18n();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const keyword = search.trim().toLowerCase();
  const filtered = entries.filter((entry) => {
    if (category !== 'all' && entry.category && entry.category !== category) {
      return false;
    }
    if (level === 'error' && entry.level !== 'error' && entry.level !== 'warn') {
      return false;
    }
    if (level === 'info' && entry.level === 'debug') {
      return false;
    }
    if (!keyword) return true;
    const text = [
      entry.message,
      entry.profileName,
      entry.proxyName,
      entry.action,
      entry.actor,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return text.includes(keyword);
  });

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (loading && entries.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-ui-xs text-ink-muted">
        {t('正在加载日志', 'Loading logs')}
      </div>
    );
  }

  if (filtered.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-ui-xs text-ink-muted">
        {t('暂无匹配的日志记录', 'No matching log entries')}
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1 font-mono text-[12px]">
      {filtered.map((entry, idx) => {
        const id = entry.id || `${entry.time || idx}-${idx}`;
        const hasDetails = Boolean(
          entry.details && Object.keys(entry.details).length > 0
        );
        const isExpanded = expandedIds.has(id);
        return (
          <div
            key={id}
            className="border-b border-line-subtle px-2 py-1.5 transition-colors hover:bg-surface-muted/60"
          >
            <div className="flex items-start gap-2">
              <span className="w-[62px] shrink-0 text-ink-subtle tabular-nums">
                {formatLogTime(entry)}
              </span>
              <StatusBadge
                label={entry.level.toUpperCase()}
                tone={levelTone(entry.level)}
                dot={false}
                className="h-4 shrink-0 px-1.5 text-[10px]"
              />
              {entry.profileName ? (
                <span className="shrink-0 rounded-full bg-brand-violet-soft px-2 py-0.5 text-[10px] font-medium text-brand-violet">
                  {entry.profileName}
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
              {hasDetails ? (
                <button
                  type="button"
                  aria-label={t('展开详情', 'Toggle details')}
                  onClick={() => toggleExpand(id)}
                  className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-hover hover:text-ink"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : null}
            </div>
            {hasDetails && isExpanded ? (
              <pre className="mt-1.5 ml-[70px] overflow-x-auto rounded-chip bg-surface-muted p-2 text-[11px] leading-relaxed text-ink-secondary">
                {JSON.stringify(entry.details, null, 2)}
              </pre>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
