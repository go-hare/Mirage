import { describe, expect, it } from 'vitest';
import {
  getAppPlatform,
  getElectronApi,
  isElectronAvailable,
  subscribeIpcEvent,
} from './ipcGateway';

describe('ipcGateway', () => {
  it('degrades safely when window.electronAPI is absent', () => {
    expect(getElectronApi()).toBeUndefined();
    expect(isElectronAvailable()).toBe(false);
    expect(getAppPlatform()).toBe('');
    const unsubscribe = subscribeIpcEvent('chrome-status-changed', () => undefined);
    expect(typeof unsubscribe).toBe('function');
    expect(() => unsubscribe()).not.toThrow();
  });
});
