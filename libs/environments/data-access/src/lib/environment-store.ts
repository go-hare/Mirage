import { create } from 'zustand';
import type {
  BatchCreateEnvironmentsInput,
  BrowserEngineType,
  ChromeEnvironment,
  DeleteGroupOptions,
  DeleteGroupResult,
  FingerprintConfig,
  ProfileMode,
  RenameGroupResult,
} from '@mirage/shared-util-domain';
import { environmentApi, trashApi } from '@mirage/shared-util-desktop';
import { getStoredLocale } from '@mirage/shared-util-i18n';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';

const FAVORITES_STORAGE_KEY = 'mirage.env.favorites';

function readStoredFavoriteIds(): string[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed) && parsed.every((id) => typeof id === 'string')) {
      return parsed;
    }
  } catch {
    // Ignore invalid storage contents
  }
  return [];
}

function writeStoredFavoriteIds(ids: readonly string[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

export interface CreateEnvironmentOptions {
  readonly mode?: ProfileMode;
  readonly browserEngine?: BrowserEngineType;
  readonly fingerprintConfig?: Partial<FingerprintConfig>;
  readonly proxyId?: string;
  readonly proxy?: string;
  readonly proxyLabel?: string;
  readonly language?: string;
  readonly timezone?: string;
  readonly followProxyLanguage?: boolean;
  readonly followProxyTimezone?: boolean;
  readonly startupUrl?: string;
  readonly tags?: string[];
}

export interface EnvironmentStoreState {
  readonly environments: ChromeEnvironment[];
  readonly trashEnvironments: ChromeEnvironment[];
  readonly trashCount: number;
  readonly loading: boolean;
  readonly trashLoading: boolean;
  readonly currentGroup: string;
  readonly emptyGroups: string[];
  readonly selectedEnvId: string | null;
  readonly favoritesOnly: boolean;
  readonly favoriteIds: string[];
  readonly detailsOpen: boolean;
  readonly loadEnvironments: (silent?: boolean) => Promise<void>;
  readonly loadEmptyGroups: () => Promise<void>;
  readonly refreshEnvironments: () => Promise<void>;
  readonly loadTrash: () => Promise<void>;
  readonly refreshTrashCount: () => Promise<void>;
  readonly createEnvironment: (
    name: string,
    groupName: string,
    notes: string,
    options?: CreateEnvironmentOptions
  ) => Promise<ChromeEnvironment>;
  readonly batchCreateEnvironments: (
    payload: BatchCreateEnvironmentsInput
  ) => Promise<ChromeEnvironment[]>;
  readonly cloneEnvironment: (
    id: string,
    customName?: string
  ) => Promise<ChromeEnvironment>;
  readonly regenerateFingerprint: (
    id: string
  ) => Promise<ChromeEnvironment | undefined>;
  readonly launchEnvironment: (id: string) => Promise<boolean>;
  readonly closeEnvironment: (id: string) => Promise<boolean>;
  readonly deleteEnvironment: (id: string) => Promise<void>;
  readonly restoreEnvironment: (id: string) => Promise<boolean>;
  readonly permanentDeleteEnvironment: (id: string) => Promise<boolean>;
  readonly emptyTrash: () => Promise<number>;
  readonly updateEnvironment: (
    id: string,
    data: Partial<ChromeEnvironment>,
    options?: { throwOnError?: boolean }
  ) => Promise<ChromeEnvironment | undefined>;
  readonly renameGroup: (
    oldName: string,
    newName: string
  ) => Promise<RenameGroupResult>;
  readonly deleteGroup: (
    groupName: string,
    options?: DeleteGroupOptions
  ) => Promise<DeleteGroupResult>;
  readonly deleteEmptyGroup: (groupName: string) => Promise<void>;
  readonly setCurrentGroup: (group: string) => void;
  readonly setSelectedEnvId: (id: string | null) => void;
  readonly setFavoritesOnly: (enabled: boolean) => void;
  readonly toggleFavorite: (id: string) => void;
  readonly setDetailsOpen: (open: boolean) => void;
  readonly subscribeDesktopEvents: () => () => void;
  readonly resetEnvironmentStore: () => void;
}

function notifyError(error: unknown): void {
  useNotificationStore
    .getState()
    .showNotification('error', formatDesktopError(error, getStoredLocale()));
}

export const useEnvironmentStore = create<EnvironmentStoreState>()(
  (set, get) => ({
    environments: [],
    trashEnvironments: [],
    trashCount: 0,
    loading: true,
    trashLoading: false,
    currentGroup: '用户分组',
    emptyGroups: [],
    selectedEnvId: null,
    favoritesOnly: false,
    favoriteIds: readStoredFavoriteIds(),
    detailsOpen: false,

    async loadEnvironments(silent = false) {
      if (!environmentApi.isAvailable()) {
        if (!silent) {
          set({ loading: false });
        }
        return;
      }
      if (!silent) {
        set({ loading: true });
      }
      try {
        const list = await environmentApi.getAll();
        set({ environments: list, loading: false });
      } catch (error) {
        if (!silent) {
          notifyError(error);
        }
        set({ loading: false });
      }
    },

    async loadEmptyGroups() {
      if (!environmentApi.isAvailable()) {
        return;
      }
      try {
        const emptyGroups = await environmentApi.getEmptyGroups();
        set({ emptyGroups });
      } catch {
        // Keep previous empty groups list
      }
    },

    async refreshEnvironments() {
      await Promise.all([
        get().loadEnvironments(true),
        get().loadEmptyGroups(),
      ]);
    },

    async loadTrash() {
      if (!trashApi.isAvailable()) {
        set({ trashLoading: false });
        return;
      }
      set({ trashLoading: true });
      try {
        const list = await trashApi.getDeletedEnvironments();
        set({
          trashEnvironments: list,
          trashCount: list.length,
          trashLoading: false,
        });
      } catch (error) {
        notifyError(error);
        set({ trashLoading: false });
      }
    },

    async refreshTrashCount() {
      if (!trashApi.isAvailable()) {
        return;
      }
      try {
        const list = await trashApi.getDeletedEnvironments();
        set({ trashEnvironments: list, trashCount: list.length });
      } catch {
        // Ignore silent badge refresh errors
      }
    },

    async createEnvironment(name, groupName, notes, options) {
      const created = await environmentApi.create(name, groupName, notes, options);
      set((state) => ({
        environments: [created, ...state.environments],
        selectedEnvId: created.id,
      }));
      void get().loadEmptyGroups();
      return created;
    },

    async batchCreateEnvironments(payload) {
      const created = await environmentApi.batchCreate(payload);
      await get().refreshEnvironments();
      if (created.length > 0) {
        set({ selectedEnvId: created[0].id });
      }
      return created;
    },

    async cloneEnvironment(id, customName) {
      const cloned = await environmentApi.clone(id, customName);
      set((state) => ({
        environments: [cloned, ...state.environments],
        selectedEnvId: cloned.id,
      }));
      return cloned;
    },

    async regenerateFingerprint(id) {
      try {
        const updated = await environmentApi.regenerateFingerprint(id);
        set((state) => ({
          environments: state.environments.map((env) =>
            env.id === updated.id ? updated : env
          ),
        }));
        return updated;
      } catch (error) {
        notifyError(error);
        return undefined;
      }
    },

    async launchEnvironment(id) {
      try {
        const ok = await environmentApi.launch(id);
        await get().loadEnvironments(true);
        return ok;
      } catch (error) {
        notifyError(error);
        return false;
      }
    },

    async closeEnvironment(id) {
      try {
        const ok = await environmentApi.close(id);
        await get().loadEnvironments(true);
        return ok;
      } catch (error) {
        notifyError(error);
        return false;
      }
    },

    async deleteEnvironment(id) {
      await environmentApi.delete(id);
      set((state) => ({
        environments: state.environments.filter((env) => env.id !== id),
        selectedEnvId: state.selectedEnvId === id ? null : state.selectedEnvId,
      }));
      await Promise.all([get().loadEmptyGroups(), get().refreshTrashCount()]);
    },

    async restoreEnvironment(id) {
      const ok = await trashApi.restore(id);
      if (ok) {
        await Promise.all([get().refreshEnvironments(), get().loadTrash()]);
      }
      return ok;
    },

    async permanentDeleteEnvironment(id) {
      const ok = await trashApi.permanentlyDelete(id);
      if (ok) {
        set((state) => {
          const nextTrash = state.trashEnvironments.filter(
            (env) => env.id !== id
          );
          return {
            trashEnvironments: nextTrash,
            trashCount: nextTrash.length,
          };
        });
      }
      return ok;
    },

    async emptyTrash() {
      const removed = await trashApi.cleanup();
      await get().loadTrash();
      return removed;
    },

    async updateEnvironment(id, data, options) {
      try {
        const updated = await environmentApi.update(id, data);
        set((state) => ({
          environments: state.environments.map((env) =>
            env.id === updated.id ? updated : env
          ),
        }));
        void get().loadEmptyGroups();
        return updated;
      } catch (error) {
        if (options?.throwOnError) {
          throw error;
        }
        notifyError(error);
        return undefined;
      }
    },

    async renameGroup(oldName, newName) {
      const result = await environmentApi.renameGroup(oldName, newName);
      set((state) => ({
        currentGroup:
          state.currentGroup === result.oldName
            ? result.newName
            : state.currentGroup,
      }));
      await get().refreshEnvironments();
      return result;
    },

    async deleteGroup(groupName, options) {
      const result = await environmentApi.deleteGroup(groupName, options);
      if (get().currentGroup === result.groupName) {
        set({ currentGroup: '用户分组' });
      }
      await get().refreshEnvironments();
      if (result.action === 'trash') {
        await get().refreshTrashCount();
      }
      return result;
    },

    async deleteEmptyGroup(groupName) {
      await environmentApi.deleteEmptyGroup(groupName);
      if (get().currentGroup === groupName) {
        set({ currentGroup: '用户分组' });
      }
      await get().loadEmptyGroups();
    },

    setCurrentGroup(group) {
      set({ currentGroup: group, favoritesOnly: false });
    },

    setSelectedEnvId(id) {
      set({ selectedEnvId: id });
    },

    setFavoritesOnly(enabled) {
      set({ favoritesOnly: enabled });
    },

    toggleFavorite(id) {
      set((state) => {
        const exists = state.favoriteIds.includes(id);
        const next = exists
          ? state.favoriteIds.filter((item) => item !== id)
          : [...state.favoriteIds, id];
        writeStoredFavoriteIds(next);
        return { favoriteIds: next };
      });
    },

    setDetailsOpen(open) {
      set({ detailsOpen: open });
    },

    subscribeDesktopEvents() {
      return environmentApi.onStatusChanged(() => {
        void get().loadEnvironments(true);
      });
    },

    resetEnvironmentStore() {
      set({
        environments: [],
        trashEnvironments: [],
        trashCount: 0,
        loading: true,
        trashLoading: false,
        currentGroup: '用户分组',
        emptyGroups: [],
        selectedEnvId: null,
        favoritesOnly: false,
        favoriteIds: readStoredFavoriteIds(),
        detailsOpen: false,
      });
    },
  })
);
