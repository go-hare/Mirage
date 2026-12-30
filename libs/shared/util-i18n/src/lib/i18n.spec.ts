import { describe, expect, it } from 'vitest';
import { createTranslator, translateBackendMessage } from './i18n';

describe('i18n', () => {
  it('creates locale-aware translator functions', () => {
    const zh = createTranslator('zh-CN');
    const en = createTranslator('en-US');
    expect(zh.t('环境', 'Profiles')).toBe('环境');
    expect(en.t('环境', 'Profiles')).toBe('Profiles');
    expect(en.isEn).toBe(true);
  });

  it('translates known backend messages into English', () => {
    expect(translateBackendMessage('代理不存在', 'en-US')).toBe(
      'Proxy not found'
    );
    expect(translateBackendMessage('代理不存在', 'zh-CN')).toBe('代理不存在');
  });
});
