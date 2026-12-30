import { useId } from 'react';
import { Switch } from '@heroui/react';
import { cn } from './cn';

export interface AppSwitchProps {
  readonly label: string;
  readonly description?: string;
  readonly isSelected: boolean;
  readonly onChange: (isSelected: boolean) => void;
  readonly isDisabled?: boolean;
  readonly className?: string;
}

export function AppSwitch({
  label,
  description,
  isSelected,
  onChange,
  isDisabled = false,
  className,
}: AppSwitchProps) {
  const labelId = useId();
  const descId = useId();

  return (
    <div
      className={cn(
        'flex w-full items-center justify-between gap-4 rounded-card border border-line bg-surface-muted/70 px-4 py-3.5 transition-colors hover:bg-surface-muted',
        isDisabled && 'opacity-60',
        className
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col gap-0.5 text-left',
          !isDisabled && 'cursor-pointer'
        )}
        onClick={() => {
          if (!isDisabled) onChange(!isSelected);
        }}
      >
        <span id={labelId} className="text-ui-base font-medium text-ink">
          {label}
        </span>
        {description ? (
          <span id={descId} className="text-ui-xs leading-relaxed text-ink-muted">
            {description}
          </span>
        ) : null}
      </div>
      <Switch
        aria-labelledby={labelId}
        aria-describedby={description ? descId : undefined}
        isSelected={isSelected}
        onChange={onChange}
        isDisabled={isDisabled}
        className="shrink-0"
      >
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch>
    </div>
  );
}
