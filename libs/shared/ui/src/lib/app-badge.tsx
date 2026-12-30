import { Chip } from '@heroui/react';
import { cn } from './cn';

export type StatusBadgeTone =
  | 'online'
  | 'warn'
  | 'danger'
  | 'info'
  | 'neutral';

const STATUS_TONE_CLASSES: Record<
  StatusBadgeTone,
  { readonly pill: string; readonly dot: string }
> = {
  online: {
    pill: 'bg-status-online-bg text-status-online-ink',
    dot: 'bg-status-online',
  },
  warn: {
    pill: 'bg-status-warn-bg text-status-warn-ink',
    dot: 'bg-status-warn',
  },
  danger: {
    pill: 'bg-danger-bg text-danger',
    dot: 'bg-danger',
  },
  info: {
    pill: 'bg-status-info-bg text-status-info-ink',
    dot: 'bg-status-info',
  },
  neutral: {
    pill: 'bg-surface-subtle text-ink-muted',
    dot: 'bg-ink-subtle',
  },
};

export interface StatusBadgeProps {
  readonly label: string;
  readonly tone?: StatusBadgeTone;
  readonly dot?: boolean;
  readonly pulse?: boolean;
  readonly className?: string;
}

export function StatusBadge({
  label,
  tone = 'neutral',
  dot = true,
  pulse = false,
  className,
}: StatusBadgeProps) {
  const styles = STATUS_TONE_CLASSES[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-2xs font-medium whitespace-nowrap',
        styles.pill,
        className
      )}
    >
      {dot ? (
        <span
          className={cn(
            'h-1.5 w-1.5 shrink-0 rounded-full',
            styles.dot,
            pulse && 'animate-pulse'
          )}
        />
      ) : null}
      <span>{label}</span>
    </span>
  );
}

export interface CountBadgeProps {
  readonly count: number;
  readonly tone?: 'neutral' | 'danger' | 'violet';
  readonly className?: string;
}

export function CountBadge({
  count,
  tone = 'neutral',
  className,
}: CountBadgeProps) {
  if (count <= 0) {
    return null;
  }
  const label = count > 99 ? '99+' : String(count);
  return (
    <span
      className={cn(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10.5px] font-semibold tabular-nums',
        tone === 'danger'
          ? 'bg-danger text-white'
          : tone === 'violet'
            ? 'bg-brand-violet-soft text-brand-violet'
            : 'bg-surface-subtle text-ink-secondary',
        className
      )}
    >
      {label}
    </span>
  );
}

export interface TagBadgeProps {
  readonly label: string;
  readonly className?: string;
}

export function TagBadge({ label, className }: TagBadgeProps) {
  return (
    <Chip
      size="sm"
      variant="soft"
      className={cn(
        'h-5 rounded-full border border-line bg-surface/80 px-2 text-2xs font-medium text-ink-secondary',
        className
      )}
    >
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}
