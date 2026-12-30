import type {
  FingerprintBrand,
  FingerprintConfig,
  FingerprintPlatform,
} from '@mirage/shared-util-domain';

export interface DesktopDevicePreset {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly platform: FingerprintPlatform;
  readonly platformVersion: string;
  readonly brand: FingerprintBrand;
  readonly hardwareConcurrency: number;
  readonly windowSize: {
    readonly width: number;
    readonly height: number;
  };
}

export const DESKTOP_DEVICE_PRESETS: readonly DesktopDevicePreset[] = [
  {
    id: 'win11-chrome-fhd',
    labelZh: 'Windows 11 台式机 · Chrome 1080p',
    labelEn: 'Windows 11 Desktop · Chrome 1080p',
    platform: 'windows',
    platformVersion: '15.0.0',
    brand: 'Chrome',
    hardwareConcurrency: 16,
    windowSize: { width: 1920, height: 1080 },
  },
  {
    id: 'win11-chrome-laptop',
    labelZh: 'Windows 11 笔记本 · Chrome',
    labelEn: 'Windows 11 Laptop · Chrome',
    platform: 'windows',
    platformVersion: '15.0.0',
    brand: 'Chrome',
    hardwareConcurrency: 8,
    windowSize: { width: 1536, height: 864 },
  },
  {
    id: 'win10-chrome-fhd',
    labelZh: 'Windows 10 台式机 · Chrome 1080p',
    labelEn: 'Windows 10 Desktop · Chrome 1080p',
    platform: 'windows',
    platformVersion: '10.0.0',
    brand: 'Chrome',
    hardwareConcurrency: 8,
    windowSize: { width: 1920, height: 1080 },
  },
  {
    id: 'win10-edge-laptop',
    labelZh: 'Windows 10 笔记本 · Edge',
    labelEn: 'Windows 10 Laptop · Edge',
    platform: 'windows',
    platformVersion: '10.0.0',
    brand: 'Edge',
    hardwareConcurrency: 8,
    windowSize: { width: 1440, height: 900 },
  },
  {
    id: 'macos15-chrome-pro',
    labelZh: 'macOS 15 Sequoia · Chrome Pro',
    labelEn: 'macOS 15 Sequoia · Chrome Pro',
    platform: 'macos',
    platformVersion: '15.3.1',
    brand: 'Chrome',
    hardwareConcurrency: 12,
    windowSize: { width: 1600, height: 900 },
  },
  {
    id: 'macos15-chrome-air',
    labelZh: 'macOS 15 Air · Chrome',
    labelEn: 'macOS 15 Air · Chrome',
    platform: 'macos',
    platformVersion: '15.2.0',
    brand: 'Chrome',
    hardwareConcurrency: 8,
    windowSize: { width: 1440, height: 900 },
  },
  {
    id: 'macos14-chrome-studio',
    labelZh: 'macOS 14 Sonoma · Chrome Studio',
    labelEn: 'macOS 14 Sonoma · Chrome Studio',
    platform: 'macos',
    platformVersion: '14.6.1',
    brand: 'Chrome',
    hardwareConcurrency: 16,
    windowSize: { width: 1920, height: 1080 },
  },
  {
    id: 'linux-chrome-desktop',
    labelZh: 'Linux 台式机 · Chrome 1080p',
    labelEn: 'Linux Desktop · Chrome 1080p',
    platform: 'linux',
    platformVersion: '6.11.0',
    brand: 'Chrome',
    hardwareConcurrency: 8,
    windowSize: { width: 1920, height: 1080 },
  },
];

export function matchDevicePreset(
  fp?: FingerprintConfig
): DesktopDevicePreset | null {
  if (!fp) return null;
  return (
    DESKTOP_DEVICE_PRESETS.find(
      (preset) =>
        preset.platform === fp.platform &&
        preset.brand === fp.brand &&
        preset.hardwareConcurrency === fp.hardwareConcurrency &&
        preset.windowSize.width === fp.windowSize.width &&
        preset.windowSize.height === fp.windowSize.height
    ) || null
  );
}

export const COMMON_LANGUAGE_PRESETS: readonly {
  readonly code: string;
  readonly zh: string;
  readonly en: string;
}[] = [
  { code: 'en-US', zh: '英语（美国）', en: 'English (US)' },
  { code: 'en-GB', zh: '英语（英国）', en: 'English (UK)' },
  { code: 'ja-JP', zh: '日语', en: 'Japanese' },
  { code: 'ko-KR', zh: '韩语', en: 'Korean' },
  { code: 'th-TH', zh: '泰语', en: 'Thai' },
  { code: 'zh-CN', zh: '简体中文', en: 'Simplified Chinese' },
  { code: 'zh-TW', zh: '繁体中文（台湾）', en: 'Traditional Chinese (TW)' },
  { code: 'zh-HK', zh: '繁体中文（香港）', en: 'Traditional Chinese (HK)' },
  { code: 'de-DE', zh: '德语', en: 'German' },
  { code: 'fr-FR', zh: '法语', en: 'French' },
  { code: 'es-ES', zh: '西班牙语', en: 'Spanish' },
];

export const COMMON_TIMEZONE_PRESETS: readonly string[] = [
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Shanghai',
  'Asia/Bangkok',
  'Australia/Sydney',
];
