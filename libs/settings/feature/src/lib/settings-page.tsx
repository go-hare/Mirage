import { Bot, Info, Package, SlidersHorizontal } from 'lucide-react';
import { cn, moveTabFocus } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';
import { AboutSettingsPanel } from './about-settings-panel';
import { AutomationSettingsPanel } from './automation-settings-panel';
import { ComponentsSettingsPanel } from './components-settings-panel';
import { GeneralSettingsSection } from './general-settings-section';

export type SettingsTab = 'general' | 'components' | 'automation' | 'about';

export interface SettingsPageProps {
  readonly activeTab: SettingsTab;
  readonly onTabChange: (tab: SettingsTab) => void;
  readonly onDataRestored: () => void;
}

const TABS: readonly {
  readonly id: SettingsTab;
  readonly zh: string;
  readonly en: string;
  readonly icon: typeof SlidersHorizontal;
}[] = [
  { id: 'general', zh: '常规', en: 'General', icon: SlidersHorizontal },
  { id: 'components', zh: '组件', en: 'Components', icon: Package },
  { id: 'automation', zh: '自动化与 MCP', en: 'Automation', icon: Bot },
  { id: 'about', zh: '关于', en: 'About', icon: Info },
];

export function SettingsPage({
  activeTab,
  onTabChange,
  onDataRestored,
}: SettingsPageProps) {
  const { t } = useI18n();

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header className="shrink-0 border-b border-line px-5 py-3.5">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3">
          <h2 className="text-ui-lg font-semibold text-ink">
            {t('设置', 'Settings')}
          </h2>

          <div
            role="tablist"
            aria-label={t('设置分组', 'Settings sections')}
            onKeyDown={moveTabFocus}
            className="flex flex-wrap items-center gap-1 rounded-[10px] bg-surface-muted/80 p-1"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-ui-xs font-medium transition-colors',
                    active
                      ? 'bg-surface text-ink shadow-card'
                      : 'text-ink-secondary hover:text-ink'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t(tab.zh, tab.en)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="ui-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {activeTab === 'general' ? (
          <GeneralSettingsSection onDataRestored={onDataRestored} />
        ) : activeTab === 'components' ? (
          <ComponentsSettingsPanel />
        ) : activeTab === 'automation' ? (
          <AutomationSettingsPanel />
        ) : (
          <AboutSettingsPanel />
        )}
      </div>
    </div>
  );
}
