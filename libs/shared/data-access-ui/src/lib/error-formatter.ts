import type { AppLocale } from '@mirage/shared-util-domain';
import { translateBackendMessage } from '@mirage/shared-util-i18n';

export function formatDesktopError(
  error: unknown,
  locale: AppLocale,
  fallback?: string
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : fallback ||
          (locale === 'en-US'
            ? 'Operation failed. Please try again.'
            : '操作失败，请稍后重试');
  const cleaned = raw.replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    ''
  );
  return translateBackendMessage(cleaned, locale);
}
