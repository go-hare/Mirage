import {
  Copy,
  Cookie,
  Focus,
  Keyboard,
  MoreHorizontal,
  Play,
  Square,
  Star,
  Trash2,
} from 'lucide-react';
import type { ChromeEnvironment } from '@mirage/shared-util-domain';
import { AppDropdown, StatusBadge, TagBadge, cn } from '@mirage/shared-ui';
import { formatGroupLabel, useI18n } from '@mirage/shared-util-i18n';

export interface EnvironmentTableRowProps {
  readonly env: ChromeEnvironment;
  readonly proxyLabel: string;
  readonly selected: boolean;
  readonly checked: boolean;
  readonly favorite: boolean;
  readonly onSelect: () => void;
  readonly onToggleCheck: () => void;
  readonly onToggleFavorite: () => void;
  readonly onContextMenu: (x: number, y: number) => void;
  readonly onLaunch: () => void;
  readonly onClose: () => void;
  readonly onFocus: () => void;
  readonly onClone: () => void;
  readonly onOpenCookies: () => void;
  readonly onOpenTyping: () => void;
  readonly onDelete: () => void;
}

export function EnvironmentTableRow({
  env,
  proxyLabel,
  selected,
  checked,
  favorite,
  onSelect,
  onToggleCheck,
  onToggleFavorite,
  onContextMenu,
  onLaunch,
  onClose,
  onFocus,
  onClone,
  onOpenCookies,
  onOpenTyping,
  onDelete,
}: EnvironmentTableRowProps) {
  const { locale, t } = useI18n();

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
        'grid cursor-pointer grid-cols-[36px_32px_minmax(180px,1.5fr)_112px_minmax(120px,1fr)_96px_104px] items-center gap-2 border-b border-line-subtle px-4 py-2.5 text-ui transition-colors outline-none',
        selected ? 'bg-brand-violet-soft/60' : 'hover:bg-surface-muted/70'
      )}
    >
      <div
        className="flex items-center justify-center"
        onClick={(event) => event.stopPropagation()}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggleCheck}
          aria-label={t(`选择 ${env.name}`, `Select ${env.name}`)}
          className="h-3.5 w-3.5 rounded accent-brand-violet"
        />
      </div>

      <div
        className="flex items-center justify-center"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          aria-label={
            favorite
              ? t('取消收藏', 'Remove favorite')
              : t('收藏环境', 'Add favorite')
          }
          onClick={onToggleFavorite}
          className={cn(
            'flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-surface-hover',
            favorite ? 'text-status-warn' : 'text-ink-subtle'
          )}
        >
          <Star className={cn('h-3.5 w-3.5', favorite && 'fill-current')} />
        </button>
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-medium text-ink">{env.name}</span>
          {env.tags.slice(0, 2).map((tag) => (
            <TagBadge key={tag} label={tag} />
          ))}
        </div>
        <p className="truncate text-ui-xs text-ink-muted">
          {env.notes || formatGroupLabel(env.groupName, locale)}
        </p>
      </div>

      <div className="truncate text-ui-xs text-ink-secondary">
        {t('指纹内核', 'Fingerprint')}
      </div>

      <div className="truncate text-ui-xs text-ink-secondary">
        {proxyLabel}
      </div>

      <div>
        <StatusBadge
          label={env.isRunning ? t('运行中', 'Running') : t('已停止', 'Stopped')}
          tone={env.isRunning ? 'online' : 'neutral'}
          pulse={env.isRunning}
        />
      </div>

      <div
        className="flex items-center justify-end gap-1"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          aria-label={env.isRunning ? t('关闭环境', 'Stop profile') : t('启动环境', 'Launch profile')}
          onClick={env.isRunning ? onClose : onLaunch}
          className={cn(
            'flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip transition-colors',
            env.isRunning
              ? 'text-danger hover:bg-danger-bg'
              : 'text-status-online hover:bg-status-online-bg'
          )}
        >
          {env.isRunning ? (
            <Square className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
        </button>

        {env.isRunning ? (
          <button
            type="button"
            aria-label={t('聚焦窗口', 'Focus window')}
            onClick={onFocus}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink"
          >
            <Focus className="h-3.5 w-3.5" />
          </button>
        ) : null}

        <AppDropdown
          ariaLabel={t('更多环境操作', 'More profile actions')}
          trigger={
            <span className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-chip text-ink-secondary hover:bg-surface-hover hover:text-ink">
              <MoreHorizontal className="h-4 w-4" />
            </span>
          }
          items={[
            {
              id: 'clone',
              label: t('克隆环境', 'Clone profile'),
              icon: <Copy className="h-3.5 w-3.5" />,
              onAction: onClone,
            },
            {
              id: 'cookies',
              label: t('Cookie 管理', 'Manage cookies'),
              icon: <Cookie className="h-3.5 w-3.5" />,
              onAction: onOpenCookies,
            },
            {
              id: 'typing',
              label: t('拟人输入', 'Type as human'),
              icon: <Keyboard className="h-3.5 w-3.5" />,
              disabled: !env.isRunning,
              onAction: onOpenTyping,
            },
            {
              id: 'delete',
              label: t('移入回收站', 'Move to trash'),
              icon: <Trash2 className="h-3.5 w-3.5" />,
              destructive: true,
              onAction: onDelete,
            },
          ]}
        />
      </div>
    </div>
  );
}
