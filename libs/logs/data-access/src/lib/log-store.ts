import { create } from 'zustand';
import {
  clearTargetLogs,
  loadLogDisplayMode,
  loadLogDockPreferences,
  readTargetLogs,
  saveLogDisplayMode,
  saveLogDockPreferences,
  type AppLog,
  type AuditLogDateSummary,
  type AuditLogQuery,
  type LogDisplayMode,
  type LogDockPreference,
  type LogDockPreferences,
  type LogLevelFilter,
  type LogScope,
  type LogTarget,
  type LogWorkspaceTab,
  type ProxyLog,
  type WorkspaceSection,
} from '@mirage/shared-util-domain';
import { proxyApi, systemApi } from '@mirage/shared-util-desktop';

export interface LogStoreState {
  readonly dockPreferences: LogDockPreferences;
  readonly displayMode: LogDisplayMode;
  readonly activeTab: LogWorkspaceTab;
  readonly profileId: string;
  readonly scope: LogScope;
  readonly level: LogLevelFilter;
  readonly paused: boolean;
  readonly followLatest: boolean;
  readonly entries: ProxyLog[];
  readonly auditEntries: AppLog[];
  readonly auditDates: AuditLogDateSummary[];
  readonly selectedAuditDate: string;
  readonly loading: boolean;
  readonly clearing: boolean;
  readonly error: string;
  readonly jumpToErrorTick: number;
  readonly updateDock: (
    section: WorkspaceSection,
    patch: Partial<LogDockPreference>
  ) => void;
  readonly setDisplayMode: (mode: LogDisplayMode) => void;
  readonly setActiveTab: (tab: LogWorkspaceTab) => void;
  readonly setProfileId: (profileId: string) => void;
  readonly setScope: (scope: LogScope) => void;
  readonly setLevel: (level: LogLevelFilter) => void;
  readonly setSelectedAuditDate: (date: string) => void;
  readonly togglePaused: () => void;
  readonly toggleFollowLatest: () => void;
  readonly jumpToError: (section: WorkspaceSection) => void;
  readonly fetchTrafficLogs: (target: LogTarget) => Promise<void>;
  readonly clearTrafficLogs: (target: LogTarget) => Promise<void>;
  readonly fetchAuditLogs: (query?: AuditLogQuery) => Promise<void>;
  readonly fetchAuditDates: () => Promise<void>;
  readonly resetLogStore: () => void;
}

export const useLogStore = create<LogStoreState>()((set, get) => ({
  dockPreferences: loadLogDockPreferences(),
  displayMode: loadLogDisplayMode(),
  activeTab: 'all',
  profileId: 'all',
  scope: '__selected__',
  level: 'all',
  paused: false,
  followLatest: true,
  entries: [],
  auditEntries: [],
  auditDates: [],
  selectedAuditDate: 'session',
  loading: false,
  clearing: false,
  error: '',
  jumpToErrorTick: 0,

  updateDock(section, patch) {
    set((state) => {
      const next: LogDockPreferences = {
        ...state.dockPreferences,
        [section]: { ...state.dockPreferences[section], ...patch },
      };
      saveLogDockPreferences(next);
      return { dockPreferences: next };
    });
  },

  setDisplayMode(mode) {
    saveLogDisplayMode(mode);
    set({ displayMode: mode });
  },

  setActiveTab(tab) {
    set({ activeTab: tab });
  },

  setProfileId(profileId) {
    set({ profileId });
  },

  setScope(scope) {
    set({ scope });
  },

  setLevel(level) {
    set({ level });
  },

  setSelectedAuditDate(date) {
    set({ selectedAuditDate: date });
  },

  togglePaused() {
    set((state) => ({ paused: !state.paused }));
  },

  toggleFollowLatest() {
    set((state) => ({ followLatest: !state.followLatest }));
  },

  jumpToError(section) {
    const nextPrefs: LogDockPreferences = {
      ...get().dockPreferences,
      [section]: { ...get().dockPreferences[section], open: true },
    };
    saveLogDockPreferences(nextPrefs);
    set((state) => ({
      activeTab: 'traffic',
      level: 'error',
      dockPreferences: nextPrefs,
      jumpToErrorTick: state.jumpToErrorTick + 1,
    }));
  },

  async fetchTrafficLogs(target) {
    if (get().paused) {
      return;
    }
    try {
      const entries = await readTargetLogs(target, (proxyId) =>
        proxyApi.getLogs(proxyId)
      );
      set({ entries, error: '' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({ error: message });
    }
  },

  async clearTrafficLogs(target) {
    set({ clearing: true });
    try {
      await clearTargetLogs(target, (proxyId) => proxyApi.clearLogs(proxyId));
      set({ entries: [], error: '' });
    } finally {
      set({ clearing: false });
    }
  },

  async fetchAuditLogs(query = {}) {
    set({ loading: true });
    try {
      const result = await systemApi.queryAuditLogs({
        date: get().selectedAuditDate,
        ...query,
      });
      set({ auditEntries: result.entries, loading: false, error: '' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({ loading: false, error: message });
    }
  },

  async fetchAuditDates() {
    try {
      const auditDates = await systemApi.listAuditLogDates();
      set({ auditDates });
    } catch {
      // Ignore transient date list errors
    }
  },

  resetLogStore() {
    set({
      dockPreferences: loadLogDockPreferences(),
      displayMode: loadLogDisplayMode(),
      activeTab: 'all',
      profileId: 'all',
      scope: '__selected__',
      level: 'all',
      paused: false,
      followLatest: true,
      entries: [],
      auditEntries: [],
      auditDates: [],
      selectedAuditDate: 'session',
      loading: false,
      clearing: false,
      error: '',
      jumpToErrorTick: 0,
    });
  },
}));
