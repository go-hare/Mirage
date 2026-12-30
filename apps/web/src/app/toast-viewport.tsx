import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { useNotificationStore } from '@mirage/shared-data-access-ui';
import { MIRAGE_TOKENS, cn } from '@mirage/shared-ui';
import type { NotificationType } from '@mirage/shared-util-domain';
import { useI18n } from '@mirage/shared-util-i18n';

const TONE_META: Record<
  NotificationType,
  {
    readonly icon: typeof Info;
    readonly ringClass: string;
    readonly iconClass: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    ringClass: 'border-status-online/25 bg-surface/94',
    iconClass: 'text-status-online',
  },
  error: {
    icon: XCircle,
    ringClass: 'border-danger/30 bg-surface/94',
    iconClass: 'text-danger',
  },
  warning: {
    icon: AlertTriangle,
    ringClass: 'border-status-warn/30 bg-surface/94',
    iconClass: 'text-status-warn',
  },
  info: {
    icon: Info,
    ringClass: 'border-status-info/25 bg-surface/94',
    iconClass: 'text-status-info',
  },
};

export interface ToastViewportProps {
  readonly bottomOffsetPx?: number;
}

export function ToastViewport({ bottomOffsetPx = 44 }: ToastViewportProps) {
  const { t } = useI18n();
  const notifications = useNotificationStore((s) => s.notifications);
  const removeNotification = useNotificationStore((s) => s.removeNotification);

  if (notifications.length === 0) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label={t('通知消息', 'Notifications')}
      style={{ bottom: bottomOffsetPx }}
      className="pointer-events-none fixed right-4 z-50 flex max-w-[min(400px,calc(100vw-32px))] flex-col gap-2 transition-[bottom] duration-150"
    >
      <AnimatePresence initial={false}>
        {notifications.map((item) => {
          const meta = TONE_META[item.type];
          const Icon = meta.icon;
          return (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: MIRAGE_TOKENS.easing }}
              className={cn(
                'pointer-events-auto flex items-start gap-2.5 rounded-card border px-3.5 py-2.5 shadow-popover backdrop-blur-xl',
                meta.ringClass
              )}
            >
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', meta.iconClass)} />
              <p className="min-w-0 flex-1 text-ui leading-snug text-ink">
                {item.message}
              </p>
              <button
                type="button"
                aria-label={t('关闭通知', 'Dismiss notification')}
                onClick={() => removeNotification(item.id)}
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
