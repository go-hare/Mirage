import { create } from 'zustand';
import type {
  AddProxySubscriptionInput,
  BatchImportProxiesInput,
  BatchImportProxiesResult,
  ManagedProxy,
  NetworkInterfaceOption,
  ProxyCoreInfo,
  ProxyExitInfo,
  ProxyInput,
  ProxySubscription,
  SubscriptionMutationResult,
  UpdateProxySubscriptionInput,
} from '@mirage/shared-util-domain';
import { proxyApi } from '@mirage/shared-util-desktop';
import { getStoredLocale } from '@mirage/shared-util-i18n';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';

export interface ProxyStoreState {
  readonly proxies: ManagedProxy[];
  readonly subscriptions: ProxySubscription[];
  readonly coreInfo: ProxyCoreInfo | null;
  readonly networkInterfaces: NetworkInterfaceOption[];
  readonly loading: boolean;
  readonly loadError: string;
  readonly selectedProxyId: string | null;
  readonly detailsOpen: boolean;
  readonly refreshingExitIds: string[];
  readonly refreshingSubscriptionIds: string[];
  readonly busyId: string | null;
  readonly loadProxies: (silent?: boolean) => Promise<void>;
  readonly loadSubscriptions: () => Promise<void>;
  readonly loadCoreInfo: () => Promise<void>;
  readonly loadNetworkInterfaces: () => Promise<NetworkInterfaceOption[]>;
  readonly saveProxy: (input: ProxyInput) => Promise<ManagedProxy>;
  readonly deleteProxy: (id: string) => Promise<void>;
  readonly startProxy: (id: string) => Promise<string>;
  readonly stopProxy: (id: string) => Promise<void>;
  readonly checkExit: (id: string) => Promise<ProxyExitInfo>;
  readonly rotateExit: (
    id: string
  ) => Promise<{ ok: boolean; statusCode: number; exitInfo?: ProxyExitInfo }>;
  readonly batchImport: (
    input: BatchImportProxiesInput
  ) => Promise<BatchImportProxiesResult>;
  readonly addSubscription: (
    input: AddProxySubscriptionInput
  ) => Promise<SubscriptionMutationResult>;
  readonly refreshSubscription: (
    id: string,
    options?: { useGlobalProxy?: boolean }
  ) => Promise<SubscriptionMutationResult>;
  readonly updateSubscription: (
    id: string,
    patch: UpdateProxySubscriptionInput
  ) => Promise<SubscriptionMutationResult>;
  readonly removeSubscription: (id: string) => Promise<void>;
  readonly setSelectedProxyId: (id: string | null) => void;
  readonly setDetailsOpen: (open: boolean) => void;
  readonly subscribeDesktopEvents: () => () => void;
  readonly resetProxyStore: () => void;
}

function notifyError(error: unknown): void {
  useNotificationStore
    .getState()
    .showNotification('error', formatDesktopError(error, getStoredLocale()));
}

export const useProxyStore = create<ProxyStoreState>()((set, get) => ({
  proxies: [],
  subscriptions: [],
  coreInfo: null,
  networkInterfaces: [],
  loading: true,
  loadError: '',
  selectedProxyId: null,
  detailsOpen: false,
  refreshingExitIds: [],
  refreshingSubscriptionIds: [],
  busyId: null,

  async loadProxies(silent = false) {
    if (!proxyApi.isAvailable()) {
      if (!silent) {
        set({ loading: false });
      }
      return;
    }
    if (!silent) {
      set({ loading: true, loadError: '' });
    }
    try {
      const [list, subscriptions] = await Promise.all([
        proxyApi.list(),
        proxyApi.listSubscriptions(),
      ]);
      set({ proxies: list, subscriptions, loading: false, loadError: '' });
    } catch (error) {
      const message = formatDesktopError(error, getStoredLocale());
      set({ loading: false, loadError: message });
    }
  },

  async loadSubscriptions() {
    if (!proxyApi.isAvailable()) {
      return;
    }
    try {
      const subscriptions = await proxyApi.listSubscriptions();
      set({ subscriptions });
    } catch {
      // Ignore transient subscription list failures
    }
  },

  async loadCoreInfo() {
    if (!proxyApi.isAvailable()) {
      return;
    }
    try {
      const coreInfo = await proxyApi.getCoreInfo();
      set({ coreInfo });
    } catch {
      // Ignore transient core info failures
    }
  },

  async loadNetworkInterfaces() {
    if (!proxyApi.isAvailable()) {
      return [];
    }
    try {
      const list = await proxyApi.listNetworkInterfaces();
      set({ networkInterfaces: list });
      return list;
    } catch {
      return get().networkInterfaces;
    }
  },

  async saveProxy(input) {
    const saved = await proxyApi.save(input);
    await get().loadProxies(true);
    set({ selectedProxyId: saved.id });
    return saved;
  },

  async deleteProxy(id) {
    set({ busyId: id });
    try {
      await proxyApi.remove(id);
      set((state) => ({
        proxies: state.proxies.filter((item) => item.id !== id),
        selectedProxyId:
          state.selectedProxyId === id ? null : state.selectedProxyId,
      }));
    } catch (error) {
      notifyError(error);
      throw error;
    } finally {
      set({ busyId: null });
    }
  },

  async startProxy(id) {
    set({ busyId: id });
    try {
      const address = await proxyApi.start(id);
      await get().loadProxies(true);
      return address;
    } catch (error) {
      notifyError(error);
      throw error;
    } finally {
      set({ busyId: null });
    }
  },

  async stopProxy(id) {
    set({ busyId: id });
    try {
      await proxyApi.stop(id);
      await get().loadProxies(true);
    } catch (error) {
      notifyError(error);
      throw error;
    } finally {
      set({ busyId: null });
    }
  },

  async checkExit(id) {
    set((state) => ({
      refreshingExitIds: state.refreshingExitIds.includes(id)
        ? state.refreshingExitIds
        : [...state.refreshingExitIds, id],
    }));
    try {
      const exitInfo = await proxyApi.refreshExitInfo(id);
      await get().loadProxies(true);
      return exitInfo;
    } finally {
      set((state) => ({
        refreshingExitIds: state.refreshingExitIds.filter((item) => item !== id),
      }));
    }
  },

  async rotateExit(id) {
    set({ busyId: id });
    try {
      const result = await proxyApi.rotateIp(id);
      await get().loadProxies(true);
      return result;
    } finally {
      set({ busyId: null });
    }
  },

  async batchImport(input) {
    const result = await proxyApi.batchImport(input);
    await get().loadProxies(true);
    return result;
  },

  async addSubscription(input) {
    const result = await proxyApi.addSubscription(input);
    await get().loadProxies(true);
    return result;
  },

  async refreshSubscription(id, options) {
    set((state) => ({
      refreshingSubscriptionIds: state.refreshingSubscriptionIds.includes(id)
        ? state.refreshingSubscriptionIds
        : [...state.refreshingSubscriptionIds, id],
    }));
    try {
      const result = await proxyApi.refreshSubscription(id, options);
      await get().loadProxies(true);
      return result;
    } catch (error) {
      await get().loadSubscriptions();
      notifyError(error);
      throw error;
    } finally {
      set((state) => ({
        refreshingSubscriptionIds: state.refreshingSubscriptionIds.filter(
          (item) => item !== id
        ),
      }));
    }
  },

  async updateSubscription(id, patch) {
    set((state) => ({
      refreshingSubscriptionIds: state.refreshingSubscriptionIds.includes(id)
        ? state.refreshingSubscriptionIds
        : [...state.refreshingSubscriptionIds, id],
    }));
    try {
      const result = await proxyApi.updateSubscription(id, patch);
      await get().loadProxies(true);
      return result;
    } catch (error) {
      notifyError(error);
      throw error;
    } finally {
      set((state) => ({
        refreshingSubscriptionIds: state.refreshingSubscriptionIds.filter(
          (item) => item !== id
        ),
      }));
    }
  },

  async removeSubscription(id) {
    set({ busyId: id });
    try {
      await proxyApi.removeSubscription(id);
      await get().loadProxies(true);
    } catch (error) {
      notifyError(error);
      throw error;
    } finally {
      set({ busyId: null });
    }
  },

  setSelectedProxyId(id) {
    set({ selectedProxyId: id });
  },

  setDetailsOpen(open) {
    set({ detailsOpen: open });
  },

  subscribeDesktopEvents() {
    return proxyApi.onStateChanged((payload) => {
      if (payload?.state !== false) {
        void get().loadProxies(true);
        void get().loadCoreInfo();
      }
    });
  },

  resetProxyStore() {
    set({
      proxies: [],
      subscriptions: [],
      coreInfo: null,
      networkInterfaces: [],
      loading: true,
      loadError: '',
      selectedProxyId: null,
      detailsOpen: false,
      refreshingExitIds: [],
      refreshingSubscriptionIds: [],
      busyId: null,
    });
  },
}));
