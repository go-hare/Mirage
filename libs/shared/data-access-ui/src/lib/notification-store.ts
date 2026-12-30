import { create } from 'zustand';
import type { NotificationType } from '@mirage/shared-util-domain';

export interface NotificationItem {
  readonly id: string;
  readonly type: NotificationType;
  readonly message: string;
  readonly duration: number;
}

export interface NotificationStoreState {
  readonly notifications: readonly NotificationItem[];
  readonly showNotification: (
    type: NotificationType,
    message: string,
    duration?: number
  ) => string;
  readonly removeNotification: (id: string) => void;
  readonly clearNotifications: () => void;
}

const MAX_VISIBLE_NOTIFICATIONS = 4;
const dismissTimers = new Map<string, number>();

function clearDismissTimer(id: string): void {
  const timer = dismissTimers.get(id);
  if (timer !== undefined && typeof window !== 'undefined') {
    window.clearTimeout(timer);
    dismissTimers.delete(id);
  }
}

export const useNotificationStore = create<NotificationStoreState>()(
  (set, get) => ({
    notifications: [],

    showNotification(type, message, duration = 4500) {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const entry: NotificationItem = { id, type, message, duration };

      set((state) => {
        const next = [...state.notifications.slice(-(MAX_VISIBLE_NOTIFICATIONS - 1)), entry];
        return { notifications: next };
      });

      if (duration > 0 && typeof window !== 'undefined') {
        const timer = window.setTimeout(() => {
          dismissTimers.delete(id);
          get().removeNotification(id);
        }, duration);
        dismissTimers.set(id, timer);
      }

      return id;
    },

    removeNotification(id) {
      clearDismissTimer(id);
      set((state) => ({
        notifications: state.notifications.filter((item) => item.id !== id),
      }));
    },

    clearNotifications() {
      for (const id of dismissTimers.keys()) {
        clearDismissTimer(id);
      }
      set({ notifications: [] });
    },
  })
);

export function attachGlobalNotificationListener(): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{
      type?: NotificationType;
      message?: string;
      duration?: number;
    }>;
    if (!custom.detail?.message || !custom.detail.type) {
      return;
    }
    useNotificationStore
      .getState()
      .showNotification(
        custom.detail.type,
        custom.detail.message,
        custom.detail.duration
      );
  };
  window.addEventListener('show-notification', handler);
  return () => {
    window.removeEventListener('show-notification', handler);
  };
}
