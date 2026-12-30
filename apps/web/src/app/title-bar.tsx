import {
  Copy,
  Edit3,
  Languages,
  LayoutGrid,
  Monitor,
  Moon,
  PanelLeft,
  Play,
  Settings,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { AppLocale, ThemeMode } from '@mirage/shared-util-domain';
import { StatusBadge, cn } from '@mirage/shared-ui';
import { systemApi } from '@mirage/shared-util-desktop';
import { useI18n } from '@mirage/shared-util-i18n';

export interface TitleBarProps {
  readonly title: string;
  readonly themeMode: ThemeMode;
  readonly onThemeModeChange: (mode: ThemeMode) => void;
  readonly locale: AppLocale;
  readonly onToggleLocale: () => void;
  readonly collapsed: boolean;
  readonly onToggleCollapsed: () => void;
  readonly runningCount: number;
  readonly trashCount: number;
  readonly logOpen: boolean;
  readonly errorCount: number;
  readonly onToggleLog: () => void;
  readonly onTileWindows?: () => void;
  readonly onProfileInspect?: () => void;
  readonly onProfileEdit?: () => void;
  readonly onProfileClone?: () => void;
  readonly onProfileLaunch?: () => void;
  readonly profileRunning?: boolean;
  readonly onOpenTrash: () => void;
  readonly onOpenSettings: () => void;
}

const THEME_OPTIONS: readonly {
  readonly id: ThemeMode;
  readonly zh: string;
  readonly en: string;
  readonly icon: typeof Sun;
}[] = [
  { id: 'light', zh: '柔雾', en: 'Pastel', icon: Sparkles },
  { id: 'pure-white', zh: '纯白', en: 'White', icon: Sun },
  { id: 'dark', zh: '深色', en: 'Dark', icon: Moon },
  { id: 'system', zh: '系统', en: 'System', icon: Monitor },
];

export function TitleBar({
  title,
  themeMode,
  onThemeModeChange,
  locale,
  onToggleLocale,
  collapsed,
  onToggleCollapsed,
  runningCount,
  trashCount,
  logOpen,
  errorCount,
  onToggleLog,
  onTileWindows,
  onProfileInspect,
  onProfileEdit,
  onProfileClone,
  onProfileLaunch,
  profileRunning = false,
  onOpenTrash,
  onOpenSettings,
}: TitleBarProps) {
  const { t } = useI18n();
  const isWindows = systemApi.getPlatform() === 'win32';

  return (
    <header
      style={
        isWindows
          ? {
              paddingRight:
                'max(148px, calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - 138px)) + 12px))',
            }
          : undefined
      }
      className="ui-header-gradient desktop-drag-region flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-4"
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          aria-label={collapsed ? t('展开侧栏', 'Expand sidebar') : t('收起侧栏', 'Collapse sidebar')}
          onClick={onToggleCollapsed}
          className="desktop-no-drag flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <span className="truncate text-ui-md font-semibold text-ink">
          {title}
        </span>

        {runningCount > 0 ? (
          <StatusBadge
            label={t(`${runningCount} 运行中`, `${runningCount} running`)}
            tone="online"
            pulse
          />
        ) : null}

        {runningCount >= 2 && onTileWindows ? (
          <button
            type="button"
            title={t('平铺窗口', 'Tile windows')}
            aria-label={t('平铺窗口', 'Tile windows')}
            onClick={onTileWindows}
            className="desktop-no-drag flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div className="desktop-no-drag flex shrink-0 items-center gap-1.5">
        {onProfileEdit || onProfileClone || onProfileLaunch || onProfileInspect ? (
          <div className="mr-1 flex items-center gap-0.5 rounded-control border border-line bg-surface/75 p-0.5">
            {onProfileInspect ? (
              <button
                type="button"
                title={t('安全自检', 'Safety check')}
                aria-label={t('安全自检', 'Safety check')}
                onClick={onProfileInspect}
                className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
              >
                <Sparkles className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {onProfileEdit ? (
              <button
                type="button"
                title={t('编辑环境', 'Edit profile')}
                aria-label={t('编辑环境', 'Edit profile')}
                onClick={onProfileEdit}
                className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {onProfileClone ? (
              <button
                type="button"
                title={t('复制环境', 'Clone profile')}
                aria-label={t('复制环境', 'Clone profile')}
                onClick={onProfileClone}
                className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {onProfileLaunch ? (
              <button
                type="button"
                disabled={profileRunning}
                title={t('启动浏览器', 'Launch browser')}
                aria-label={t('启动浏览器', 'Launch browser')}
                onClick={onProfileLaunch}
                className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink disabled:opacity-35"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : null}
          </div>
        ) : null}

        <div
          role="group"
          aria-label={t('外观模式', 'Appearance')}
          className="flex items-center gap-0.5 rounded-control border border-line bg-surface/75 p-0.5"
        >
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon;
            const selected = themeMode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                aria-label={t(option.zh, option.en)}
                title={t(option.zh, option.en)}
                onClick={() => onThemeModeChange(option.id)}
                className={cn(
                  'flex h-6 w-7 cursor-pointer items-center justify-center rounded-chip transition-colors',
                  selected
                    ? 'bg-surface-inverse text-surface'
                    : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label={t('切换语言', 'Switch language')}
          onClick={onToggleLocale}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-chip px-2 text-ui-xs font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink"
        >
          <Languages className="h-3.5 w-3.5" />
          <span>{locale === 'zh-CN' ? 'EN' : '中'}</span>
        </button>

        <button
          type="button"
          aria-label={t('日志', 'Logs')}
          title={t('日志', 'Logs')}
          aria-pressed={logOpen}
          onClick={onToggleLog}
          className={cn(
            'relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip transition-colors',
            logOpen
              ? 'bg-surface-hover text-ink'
              : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
          )}
        >
          <Terminal className="h-4 w-4" />
          {errorCount > 0 ? (
            <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-danger" />
          ) : null}
        </button>

        <button
          type="button"
          aria-label={t('回收站', 'Trash')}
          title={t('回收站', 'Trash')}
          onClick={onOpenTrash}
          className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
        >
          <Trash2 className="h-4 w-4" />
          {trashCount > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#2563EB] px-1 text-[9px] font-semibold text-white tabular-nums">
              {trashCount > 9 ? '9+' : trashCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-label={t('打开设置', 'Open settings')}
          title={t('设置', 'Settings')}
          onClick={onOpenSettings}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
