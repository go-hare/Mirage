import { ListBox, Select } from '@heroui/react';
import { cn } from './cn';

export interface AppSelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface AppSelectProps {
  readonly value: string;
  readonly options: readonly AppSelectOption[];
  readonly onChange: (value: string) => void;
  readonly ariaLabel: string;
  readonly placeholder?: string;
  readonly isDisabled?: boolean;
  readonly className?: string;
  readonly triggerClassName?: string;
  readonly popoverClassName?: string;
}

export function AppSelect({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder,
  isDisabled = false,
  className,
  triggerClassName,
  popoverClassName,
}: AppSelectProps) {
  const validOptions = options.filter((opt) => opt.value !== '');

  return (
    <Select
      aria-label={ariaLabel}
      placeholder={placeholder}
      isDisabled={isDisabled}
      fullWidth
      value={value || null}
      onChange={(key) => {
        if (key !== null) {
          onChange(String(key));
        }
      }}
      className={cn('w-full gap-0', className)}
    >
      <Select.Trigger
        className={cn(
          'flex h-8 min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[9px] border border-line bg-surface-muted/75 px-2.5 py-0 text-[12.5px] text-ink shadow-none transition-colors outline-none hover:bg-surface-muted focus-visible:border-line-strong focus-visible:bg-surface disabled:cursor-not-allowed disabled:opacity-55',
          triggerClassName
        )}
      >
        <Select.Value className="truncate text-left text-[12.5px] text-ink data-[placeholder=true]:text-ink-muted" />
        <Select.Indicator className="static end-auto inset-y-auto size-3.5 shrink-0 text-ink-muted" />
      </Select.Trigger>
      <Select.Popover
        placement="bottom start"
        className={cn(
          'z-50 min-w-(--trigger-width) !overflow-hidden rounded-[12px] border border-line bg-surface/96 p-0 shadow-popover backdrop-blur-xl',
          popoverClassName
        )}
      >
        <ListBox className="ui-scrollbar max-h-[260px] overflow-y-auto overscroll-contain p-1.5 outline-none">
          {validOptions.map((opt) => (
            <ListBox.Item
              key={opt.value}
              id={opt.value}
              textValue={opt.label}
              isDisabled={opt.disabled}
              className="relative flex min-h-8 cursor-pointer items-center justify-between rounded-[8px] px-2.5 py-1.5 pe-7 text-[12.5px] text-ink transition-colors outline-none data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-50 data-[focus-visible]:bg-surface-muted data-[hovered]:bg-surface-muted data-[selected]:bg-[#2563EB]/10 data-[selected]:font-medium data-[selected]:text-[#2563EB] dark:data-[selected]:bg-[#3B82F6]/20 dark:data-[selected]:text-[#60A5FA]"
            >
              <span className="truncate">{opt.label}</span>
              <ListBox.ItemIndicator className="text-[#2563EB] dark:text-[#60A5FA]" />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
