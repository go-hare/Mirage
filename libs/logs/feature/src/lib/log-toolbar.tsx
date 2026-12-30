import {
  ArrowDownToLine,
  Download,
  FolderOpen,
  Maximize2,
  PanelBottom,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AuditLogDateSummary,
  LogDisplayMode,
  LogLevelFilter,
  LogWorkspaceTab,
} from '@mirage/shared-util-domain';
import { AppSelect, cn, moveTabFocus } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface LogToolbarProps {
  readonly activeTab: LogWorkspaceTab;
  readonly onActiveTabChange: (tab: LogWorkspaceTab) => void;
  readonly displayMode: LogDisplayMode;
  readonly onDisplayModeChange: (mode: LogDisplayMode) => void;
  readonly search: string;
  readonly onSearchChange: (value: string) => void;
  readonly level: LogLevelFilter;
  readonly onLevelChange: (level: LogLevelFilter) => void;
  readonly auditDates: readonly AuditLogDateSummary[];
  readonly selectedDate: string;
  readonly onSelectedDateChange: (date: string) => void;
  readonly paused: boolean;
  readonly onTogglePaused: () => void;
  readonly followLatest: boolean;
  readonly onToggleFollowLatest: () => void;
  readonly busy: boolean;
  readonly onRefresh: () => void;
  readonly onExport: () => void;
  readonly onOpenDir: () => void;
  readonly onClear: () => void;
  readonly onClose: () => void;
}

const TABS: readonly {
  readonly id: LogWorkspaceTab;
  readonly zh: string;
  readonly en: string;
}[] = [
  { id: 'all', zh: '全部', en: 'All' },
  { id: 'profile', zh: '环境', en: 'Profiles' },
  { id: 'automation', zh: '自动化', en: 'Automation' },
  { id: 'proxy', zh: '代理', en: 'Proxies' },
  { id: 'app', zh: '应用', en: 'App' },
  { id: 'traffic', zh: '实时流量', en: 'Traffic' },
];

export function LogToolbar({
  activeTab,
  onActiveTabChange,
  displayMode,
  onDisplayModeChange,
  search,
  onSearchChange,
  level,
  onLevelChange,
  auditDates,
  selectedDate,
  onSelectedDateChange,
  paused,
  onTogglePaused,
  followLatest,
  onToggleFollowLatest,
  busy,
  onRefresh,
  onExport,
  onOpenDir,
  onClear,
  onClose,
}: LogToolbarProps) {
  const { t } = useI18n();
  const isTraffic = activeTab === 'traffic';

  return (
    <div className="flex shrink-0 flex-col gap-2 border-b border-line px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label={t('日志分类', 'Log categories')}
          onKeyDown={moveTabFocus}
          className="flex flex-wrap items-center gap-1 rounded-control bg-surface-muted/80 p-0.5"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onActiveTabChange(tab.id)}
                className={cn(
                  'h-6 cursor-pointer rounded-chip px-2.5 text-ui-xs font-medium transition-colors',
                  active
                    ? 'bg-surface text-ink shadow-card'
                    : 'text-ink-secondary hover:text-ink'
                )}
              >
                {t(tab.zh, tab.en)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={
              displayMode === 'dock'
                ? t('弹出为窗口', 'Expand to modal')
                : t('停靠到底部', 'Dock to bottom')
            }
            onClick={() =>
              onDisplayModeChange(displayMode === 'dock' ? 'modal' : 'dock')
            }
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink"
          >
            {displayMode === 'dock' ? (
              <Maximize2 className="h-3.5 w-3.5" />
            ) : (
              <PanelBottom className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            aria-label={t('关闭日志面板', 'Close logs')}
            onClick={onClose}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex h-7 min-w-[160px] flex-1 max-w-[260px] items-center gap-1.5 rounded-chip border border-line bg-surface px-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
          <input
            type="text"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('筛选日志内容', 'Filter log entries')}
            aria-label={t('筛选日志', 'Filter logs')}
            className="min-w-0 flex-1 bg-transparent text-ui-xs text-ink outline-none placeholder:text-ink-subtle"
          />
        </div>

        <AppSelect
          ariaLabel={t('日志级别', 'Log level')}
          value={level}
          className="w-auto min-w-[104px]"
          triggerClassName="h-7 min-h-7 rounded-chip bg-surface px-2 text-ui-xs"
          options={[
            { value: 'all', label: t('全部级别', 'All levels') },
            { value: 'info', label: t('常规信息', 'Info') },
            { value: 'error', label: t('仅错误', 'Errors') },
          ]}
          onChange={(nextValue) => onLevelChange(nextValue as LogLevelFilter)}
        />

        {!isTraffic ? (
          <AppSelect
            ariaLabel={t('日志日期', 'Log date')}
            value={selectedDate}
            className="w-auto min-w-[116px]"
            triggerClassName="h-7 min-h-7 rounded-chip bg-surface px-2 text-ui-xs"
            options={[
              { value: 'session', label: t('当前会话', 'Current session') },
              ...auditDates.map((item) => ({
                value: item.date,
                label: item.date,
              })),
            ]}
            onChange={onSelectedDateChange}
          />
        ) : null}

        <div className="ml-auto flex items-center gap-1">
          {isTraffic ? (
            <>
              <button
                type="button"
                aria-pressed={paused}
                onClick={onTogglePaused}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip px-2 text-ui-xs font-medium transition-colors',
                  paused
                    ? 'bg-status-warn-bg text-status-warn-ink'
                    : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                )}
              >
                {paused ? (
                  <Play className="h-3.5 w-3.5" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
                <span>{paused ? t('继续', 'Resume') : t('暂停', 'Pause')}</span>
              </button>
              <button
                type="button"
                aria-pressed={followLatest}
                onClick={onToggleFollowLatest}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip px-2 text-ui-xs font-medium transition-colors',
                  followLatest
                    ? 'bg-brand-violet-soft text-brand-violet'
                    : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                )}
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                <span>{t('跟随最新', 'Follow')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label={t('导出日志', 'Export logs')}
                onClick={onExport}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={t('打开日志目录', 'Open logs folder')}
                onClick={onOpenDir}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink"
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={t('刷新日志', 'Refresh logs')}
            disabled={busy}
            onClick={onRefresh}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('清空日志', 'Clear logs')}
            disabled={busy}
            onClick={onClear}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary transition-colors hover:bg-danger-bg hover:text-danger disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
