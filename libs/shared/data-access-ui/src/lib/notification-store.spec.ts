import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDesktopError } from './error-formatter';
import {
  attachGlobalNotificationListener,
  useNotificationStore,
} from './notification-store';

describe('useNotificationStore', () => {
  afterEach(() => {
    useNotificationStore.getState().clearNotifications();
    vi.useRealTimers();
  });

  it('caps visible notifications and supports auto-dismiss', () => {
    vi.useFakeTimers();
    const store = useNotificationStore.getState();
    store.showNotification('info', 'one', 0);
    store.showNotification('info', 'two', 0);
    store.showNotification('info', 'three', 0);
    store.showNotification('info', 'four', 0);
    store.showNotification('success', 'five', 1000);

    expect(useNotificationStore.getState().notifications).toHaveLength(4);
    expect(useNotificationStore.getState().notifications[3].message).toBe('five');

    vi.advanceTimersByTime(1000);
    expect(useNotificationStore.getState().notifications).toHaveLength(3);
  });

  it('subscribes to global show-notification custom events', () => {
    const detach = attachGlobalNotificationListener();
    window.dispatchEvent(
      new CustomEvent('show-notification', {
        detail: { type: 'error', message: 'boom', duration: 0 },
      })
    );
    expect(useNotificationStore.getState().notifications[0]?.message).toBe(
      'boom'
    );
    detach();
  });

  it('strips Electron IPC wrapper prefix in formatDesktopError', () => {
    const err = new Error(
      "Error invoking remote method 'proxy:get': Error: 代理不存在"
    );
    expect(formatDesktopError(err, 'en-US')).toBe('Proxy not found');
    expect(formatDesktopError(err, 'zh-CN')).toBe('代理不存在');
  });
});
