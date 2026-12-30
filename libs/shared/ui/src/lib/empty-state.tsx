import type { ReactNode } from 'react';
import { cn } from './cn';

export interface EmptyStateProps {
  readonly icon?: ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
  readonly className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-panel border border-dashed border-line-strong bg-surface/60 px-6 py-12 text-center',
        className
      )}
    >
      {icon ? (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-card bg-brand-violet-soft text-brand-violet">
          {icon}
        </div>
      ) : null}
      <h3 className="text-ui-base font-semibold text-ink">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-[380px] text-ui-xs leading-relaxed text-ink-muted">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
