import { afterEach, describe, expect, it } from 'vitest';
import { useProxyStore } from './proxy-store';

describe('useProxyStore', () => {
  afterEach(() => {
    useProxyStore.getState().resetProxyStore();
  });

  it('tracks selection and details drawer visibility cleanly', () => {
    const store = useProxyStore.getState();
    store.setSelectedProxyId('proxy-1');
    store.setDetailsOpen(true);
    expect(useProxyStore.getState().selectedProxyId).toBe('proxy-1');
    expect(useProxyStore.getState().detailsOpen).toBe(true);
  });

  it('degrades gracefully when Electron proxy API is unavailable', async () => {
    await useProxyStore.getState().loadProxies();
    expect(useProxyStore.getState().loading).toBe(false);
    expect(useProxyStore.getState().proxies).toEqual([]);
  });
});
