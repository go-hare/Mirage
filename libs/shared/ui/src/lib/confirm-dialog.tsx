import { Button } from '@heroui/react';
import { AppModal } from './app-modal';
import { cn } from './cn';

export interface ConfirmDialogProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly destructive?: boolean;
  readonly isBusy?: boolean;
  readonly onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  isOpen,
  onOpenChange,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  destructive = false,
  isBusy = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <AppModal
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (!isBusy) onOpenChange(next);
      }}
      title={title}
      size="sm"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            isDisabled={isBusy}
            onPress={() => onOpenChange(false)}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            isDisabled={isBusy}
            onPress={() => {
              void onConfirm();
            }}
            className={cn(
              'h-9 rounded-control px-4 text-ui font-medium',
              destructive ? 'ui-btn-danger' : 'ui-btn-primary'
            )}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description ? (
        <p className="text-ui leading-relaxed text-ink-secondary">
          {description}
        </p>
      ) : null}
    </AppModal>
  );
}
