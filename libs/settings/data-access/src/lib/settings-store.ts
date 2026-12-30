import { create } from 'zustand';
import type {
  AppLocale,
  AppSettings,
  AutomationConfigPatch,
  AutomationStatus,
  KernelDownloadProgress,
  KernelStatus,
  ThemeMode,
} from '@mirage/shared-util-domain';
import {
  automationApi,
  kernelApi,
  systemApi,
} from '@mirage/shared-util-desktop';
import { getStoredLocale, saveStoredLocale } from '@mirage/shared-util-i18n';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import {
  applyThemeToDocument,
  normalizeThemePreference,
  readStoredThemePreference,
  resolveThemePreference,
  type ResolvedTheme,
} from './theme-sync';

function getInitialThemeMode(): ThemeMode {
  return readStoredThemePreference() ?? 'light';
}

function getInitialResolvedTheme(mode: ThemeMode): ResolvedTheme {
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  return resolveThemePreference(mode, prefersDark);
}

function createDefaultSettings(): AppSettings {
  const theme = getInitialThemeMode();
  return {
    dataPath: '',
    globalProxy: { enabled: false, address: '' },
    startupUrl: '',
    theme,
    locale: getStoredLocale(),
    requireHealthCheckOnLaunch: true,
    initialSetupCompleted: false,
  };
}

let detachThemeListener: (() => void) | null = null;

export interface SettingsStoreState {
  readonly settings: AppSettings;
  readonly loading: boolean;
  readonly themeMode: ThemeMode;
  readonly resolvedTheme: ResolvedTheme;
  readonly locale: AppLocale;
  readonly appVersion: string;
  readonly kernelStatus: KernelStatus | null;
  readonly kernelProgress: KernelDownloadProgress | null;
  readonly automationStatus: AutomationStatus | null;
  readonly loadSettings: () => Promise<void>;
  readonly saveSettings: (next: AppSettings) => Promise<boolean>;
  readonly setThemeMode: (mode: ThemeMode) => Promise<void>;
  readonly setLocale: (locale: AppLocale) => Promise<void>;
  readonly loadAppInfo: () => Promise<void>;
  readonly loadKernelStatus: () => Promise<void>;
  readonly setKernelStatus: (status: KernelStatus | null) => void;
  readonly loadAutomationStatus: () => Promise<void>;
  readonly updateAutomationConfig: (
    patch: AutomationConfigPatch
  ) => Promise<AutomationStatus>;
  readonly rotateAutomationToken: () => Promise<string | null>;
  readonly subscribeDesktopEvents: () => () => void;
  readonly resetSettingsStore: () => void;
}

export const useSettingsStore = create<SettingsStoreState>()((set, get) => {
  const initialSettings = createDefaultSettings();
  const initialThemeMode = initialSettings.theme ?? 'light';
  return {
    settings: initialSettings,
    loading: true,
    themeMode: initialThemeMode,
    resolvedTheme: getInitialResolvedTheme(initialThemeMode),
    locale: initialSettings.locale === 'zh-CN' ? 'zh-CN' : 'en-US',
    appVersion: '0.19.3',
    kernelStatus: null,
    kernelProgress: null,
    automationStatus: null,

    async loadSettings() {
      if (!systemApi.hasSettingsApi()) {
        set({ loading: false });
        return;
      }
      set({ loading: true });
      try {
        const loaded = await systemApi.getSettings();
        const themeMode = normalizeThemePreference(loaded.theme);
        const locale: AppLocale =
          loaded.locale === 'zh-CN' || loaded.locale === 'en-US'
            ? loaded.locale
            : getStoredLocale();
        saveStoredLocale(locale);
        detachThemeListener?.();
        detachThemeListener = applyThemeToDocument(themeMode, (resolved) => {
          set({ resolvedTheme: resolved });
          void systemApi.setTheme(themeMode, resolved === 'dark');
        });
        set({
          settings: { ...loaded, theme: themeMode, locale },
          themeMode,
          locale,
          loading: false,
        });
      } catch (error) {
        const locale = get().locale;
        useNotificationStore
          .getState()
          .showNotification('error', formatDesktopError(error, locale));
        set({ loading: false });
      }
    },

    async saveSettings(next) {
      if (!systemApi.hasSettingsApi()) {
        return false;
      }
      try {
        const ok = await systemApi.saveSettings(next);
        if (ok) {
          const themeMode = normalizeThemePreference(
            next.theme ?? get().themeMode
          );
          const locale: AppLocale =
            next.locale === 'zh-CN' || next.locale === 'en-US'
              ? next.locale
              : get().locale;
          saveStoredLocale(locale);
          set((state) => ({
            settings: { ...state.settings, ...next, theme: themeMode, locale },
            themeMode,
            locale,
          }));
        }
        return ok;
      } catch (error) {
        useNotificationStore
          .getState()
          .showNotification('error', formatDesktopError(error, get().locale));
        return false;
      }
    },

    async setThemeMode(mode) {
      const normalized = normalizeThemePreference(mode);
      detachThemeListener?.();
      let resolved: ResolvedTheme = getInitialResolvedTheme(normalized);
      detachThemeListener = applyThemeToDocument(normalized, (nextResolved) => {
        resolved = nextResolved;
        set({ resolvedTheme: nextResolved });
        void systemApi.setTheme(normalized, nextResolved === 'dark');
      });
      set((state) => ({
        themeMode: normalized,
        resolvedTheme: resolved,
        settings: { ...state.settings, theme: normalized },
      }));

      const dataPath = get().settings.dataPath;
      if (systemApi.hasSettingsApi() && dataPath) {
        try {
          await systemApi.saveSettings({ dataPath, theme: normalized });
        } catch {
          // Keep live theme if persistence fails while storage is busy
        }
      }
    },

    async setLocale(locale) {
      saveStoredLocale(locale);
      set((state) => ({
        locale,
        settings: { ...state.settings, locale },
      }));
      const dataPath = get().settings.dataPath;
      if (systemApi.hasSettingsApi() && dataPath) {
        try {
          await systemApi.saveSettings({ dataPath, locale });
        } catch {
          // Keep live locale if persistence fails
        }
      }
    },

    async loadAppInfo() {
      const info = await systemApi.getAppInfo();
      if (info?.version) {
        set({ appVersion: info.version });
      }
    },

    async loadKernelStatus() {
      const status = await kernelApi.getStatus();
      if (status) {
        set({ kernelStatus: status });
      }
    },

    setKernelStatus(status) {
      set({ kernelStatus: status });
    },

    async loadAutomationStatus() {
      const status = await automationApi.getStatus();
      if (status) {
        set({ automationStatus: status });
      }
    },

    async updateAutomationConfig(patch) {
      const updated = await automationApi.updateConfig(patch);
      set({ automationStatus: updated });
      return updated;
    },

    async rotateAutomationToken() {
      const token = await automationApi.rotateToken();
      await get().loadAutomationStatus();
      return token;
    },

    subscribeDesktopEvents() {
      const offProgress = kernelApi.onDownloadProgress((progress) => {
        if (progress.stage === 'done' || progress.stage === 'error') {
          set({ kernelProgress: null });
          return;
        }
        set({ kernelProgress: progress });
      });
      const offAutomation = automationApi.onStateChanged((status) => {
        set({ automationStatus: status });
      });
      return () => {
        offProgress();
        offAutomation();
      };
    },

    resetSettingsStore() {
      detachThemeListener?.();
      detachThemeListener = null;
      const fresh = createDefaultSettings();
      const mode = fresh.theme ?? 'light';
      set({
        settings: fresh,
        loading: true,
        themeMode: mode,
        resolvedTheme: getInitialResolvedTheme(mode),
        locale: fresh.locale === 'zh-CN' ? 'zh-CN' : 'en-US',
        appVersion: '0.19.3',
        kernelStatus: null,
        kernelProgress: null,
        automationStatus: null,
      });
    },
  };
});
