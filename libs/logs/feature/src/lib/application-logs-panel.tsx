import { useCallback, useEffect, useRef, useState } from 'react';
import type { LogTarget, ManagedProxy } from '@mirage/shared-util-domain';
import { systemApi } from '@mirage/shared-util-desktop';
import { AppModal } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';
import { useLogStore } from '@mirage/logs-data-access';
import { AuditLogList } from './audit-log-list';
import { LogToolbar } from './log-toolbar';
import { ProxyTrafficConsole } from './proxy-traffic-console';

export interface ApplicationLogsPanelProps {
  readonly open: boolean;
  readonly height: number;
  readonly onHeightChange: (nextHeight: number) => void;
  readonly onClose: () => void;
  readonly proxies: readonly ManagedProxy[];
  readonly target: LogTarget;
}

export function ApplicationLogsPanel({
  open,
  height,
  onHeightChange,
  onClose,
  proxies,
  target,
}: ApplicationLogsPanelProps) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const dragStateRef = useRef<{ startY: number; startHeight: number } | null>(
    null
  );

  const displayMode = useLogStore((s) => s.displayMode);
  const activeTab = useLogStore((s) => s.activeTab);
  const scope = useLogStore((s) => s.scope);
  const level = useLogStore((s) => s.level);
  const paused = useLogStore((s) => s.paused);
  const followLatest = useLogStore((s) => s.followLatest);
  const entries = useLogStore((s) => s.entries);
  const auditEntries = useLogStore((s) => s.auditEntries);
  const auditDates = useLogStore((s) => s.auditDates);
  const selectedAuditDate = useLogStore((s) => s.selectedAuditDate);
  const loading = useLogStore((s) => s.loading);
  const clearing = useLogStore((s) => s.clearing);
  const error = useLogStore((s) => s.error);
  const jumpToErrorTick = useLogStore((s) => s.jumpToErrorTick);

  const setDisplayMode = useLogStore((s) => s.setDisplayMode);
  const setActiveTab = useLogStore((s) => s.setActiveTab);
  const setScope = useLogStore((s) => s.setScope);
  const setLevel = useLogStore((s) => s.setLevel);
  const setSelectedAuditDate = useLogStore((s) => s.setSelectedAuditDate);
  const togglePaused = useLogStore((s) => s.togglePaused);
  const toggleFollowLatest = useLogStore((s) => s.toggleFollowLatest);
  const fetchTrafficLogs = useLogStore((s) => s.fetchTrafficLogs);
  const clearTrafficLogs = useLogStore((s) => s.clearTrafficLogs);
  const fetchAuditLogs = useLogStore((s) => s.fetchAuditLogs);
  const fetchAuditDates = useLogStore((s) => s.fetchAuditDates);

  const refreshActive = useCallback(() => {
    if (activeTab === 'traffic') {
      void fetchTrafficLogs(target);
    } else {
      void fetchAuditLogs({ date: selectedAuditDate });
    }
  }, [activeTab, fetchAuditLogs, fetchTrafficLogs, selectedAuditDate, target]);

  useEffect(() => {
    if (!open) return;
    void fetchAuditDates();
    refreshActive();
  }, [open, fetchAuditDates, refreshActive]);

  useEffect(() => {
    if (!open) return;
    const handlePointerMove = (event: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state) return;
      const delta = state.startY - event.clientY;
      onHeightChange(Math.min(480, Math.max(140, state.startHeight + delta)));
    };
    const handlePointerUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [open, onHeightChange]);

  const handleClear = () => {
    if (activeTab === 'traffic') {
      void clearTrafficLogs(target);
    } else {
      void systemApi.clearAppLogs().then(() => refreshActive());
    }
  };

  if (!open) {
    return null;
  }

  const content = (
    <div className="flex h-full min-h-0 flex-col bg-surface/92">
      <LogToolbar
        activeTab={activeTab}
        onActiveTabChange={setActiveTab}
        displayMode={displayMode}
        onDisplayModeChange={setDisplayMode}
        search={search}
        onSearchChange={setSearch}
        level={level}
        onLevelChange={setLevel}
        auditDates={auditDates}
        selectedDate={selectedAuditDate}
        onSelectedDateChange={setSelectedAuditDate}
        paused={paused}
        onTogglePaused={togglePaused}
        followLatest={followLatest}
        onToggleFollowLatest={toggleFollowLatest}
        busy={loading || clearing}
        onRefresh={refreshActive}
        onExport={() => {
          void systemApi.exportAuditLogs({ date: selectedAuditDate });
        }}
        onOpenDir={() => {
          void systemApi.openAuditLogsDir();
        }}
        onClear={handleClear}
        onClose={onClose}
      />

      {activeTab === 'traffic' ? (
        <ProxyTrafficConsole
          proxies={proxies}
          scopeLabel={target.label}
          hasTarget={target.kind !== 'none'}
          emptyMessage={target.kind === 'none' ? target.emptyMessage : undefined}
          errorMessage={error || undefined}
          scope={scope}
          onScopeChange={setScope}
          level={level}
          search={search}
          logs={entries}
          followLatest={followLatest}
          jumpToErrorTick={jumpToErrorTick}
        />
      ) : (
        <AuditLogList
          entries={auditEntries}
          search={search}
          level={level}
          category={activeTab}
          loading={loading}
        />
      )}
    </div>
  );

  if (displayMode === 'modal') {
    return (
      <AppModal
        isOpen
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={t('应用与代理日志', 'Application and Proxy Logs')}
        size="lg"
        className="h-[min(78vh,680px)] w-[min(1040px,92vw)] max-w-none"
      >
        <div className="-mx-6 -my-5 flex h-[calc(100%+40px)] flex-col">
          {content}
        </div>
      </AppModal>
    );
  }

  return (
    <section
      aria-label={t('日志面板', 'Logs panel')}
      style={{ height }}
      className="relative flex shrink-0 flex-col border-t border-line bg-surface/94 backdrop-blur-xl"
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('调整日志面板高度', 'Resize logs panel')}
        onPointerDown={(event) => {
          dragStateRef.current = {
            startY: event.clientY,
            startHeight: height,
          };
        }}
        className="absolute inset-x-0 top-0 z-10 h-1.5 cursor-ns-resize hover:bg-brand-violet/25"
      />
      {content}
    </section>
  );
}
