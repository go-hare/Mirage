import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import { useEnvironmentStore } from '@mirage/environments-data-access';
import { useNotificationStore } from '@mirage/shared-data-access-ui';
import { Button, ConfirmDialog, EmptyState } from '@mirage/shared-ui';
import { pluralizeEn, useI18n } from '@mirage/shared-util-i18n';

export function TrashPage() {
  const { t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const trashEnvironments = useEnvironmentStore((s) => s.trashEnvironments);
  const loading = useEnvironmentStore((s) => s.trashLoading);
  const loadTrash = useEnvironmentStore((s) => s.loadTrash);
  const restoreEnvironment = useEnvironmentStore((s) => s.restoreEnvironment);
  const permanentDeleteEnvironment = useEnvironmentStore(
    (s) => s.permanentDeleteEnvironment
  );
  const emptyTrash = useEnvironmentStore((s) => s.emptyTrash);

  const [search, setSearch] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [cleanupOpen, setCleanupOpen] = useState(false);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return trashEnvironments;
    return trashEnvironments.filter((env) =>
      `${env.name} ${env.notes}`.toLowerCase().includes(keyword)
    );
  }, [trashEnvironments, search]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-ui-lg font-semibold text-ink">
            {t('回收站', 'Trash')}
          </h2>
          <p className="mt-0.5 text-ui-xs text-ink-muted">
            {t(
              `${trashEnvironments.length} 个已删除环境`,
              pluralizeEn(trashEnvironments.length, 'deleted profile', 'deleted profiles')
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex h-8 w-[220px] items-center gap-1.5 rounded-[9px] border border-line bg-surface/90 px-2.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t('搜索回收站', 'Search trash')}
              placeholder={t('搜索已删除环境', 'Search deleted profiles')}
              className="min-w-0 flex-1 bg-transparent text-ui-xs text-ink outline-none placeholder:text-ink-subtle"
            />
          </div>

          <Button
            type="button"
            variant="ghost"
            isDisabled={trashEnvironments.length === 0}
            onPress={() => setCleanupOpen(true)}
            className="ui-btn-danger h-8 rounded-control px-3 text-ui-xs font-medium"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('清理过期', 'Clean expired')}</span>
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4">
        {loading ? (
          <div className="flex flex-1 items-center justify-center text-ui-xs text-ink-muted">
            {t('正在加载回收站', 'Loading trash')}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState
              icon={<Trash2 className="h-6 w-6" />}
              title={t('回收站是空的', 'Trash is empty')}
              description={t(
                '被删除的环境会暂时保留在这里，可随时恢复或彻底清理。',
                'Deleted profiles stay here until restored or permanently removed.'
              )}
            />
          </div>
        ) : (
          <div className="ui-scrollbar min-h-0 flex-1 overflow-y-auto rounded-panel border border-line bg-surface/80 shadow-card">
            {filtered.map((env) => (
              <div
                key={env.id}
                className="flex items-center justify-between gap-3 border-b border-line-subtle px-4 py-3 text-ui hover:bg-surface-muted/70"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-ink">{env.name}</div>
                  <div className="truncate text-ui-xs text-ink-muted">
                    {env.deletedAt || env.notes || ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onPress={() => {
                      void restoreEnvironment(env.id).then((ok) => {
                        if (ok) {
                          showNotification(
                            'success',
                            t(`已恢复“${env.name}”`, `Restored "${env.name}"`)
                          );
                        }
                      });
                    }}
                    className="ui-btn-secondary h-7 rounded-chip px-2.5 text-ui-xs font-medium"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t('恢复', 'Restore')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onPress={() => setDeleteId(env.id)}
                    className="ui-btn-danger h-7 rounded-chip px-2.5 text-ui-xs font-medium"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('彻底删除', 'Delete')}</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(deleteId)}
        onOpenChange={(next) => {
          if (!next) setDeleteId(null);
        }}
        title={t('彻底删除环境', 'Delete permanently')}
        description={t(
          '彻底删除后无法恢复该环境的浏览器数据与指纹配置。',
          'This permanently removes the profile data and cannot be undone.'
        )}
        confirmLabel={t('彻底删除', 'Delete forever')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={async () => {
          if (!deleteId) return;
          await permanentDeleteEnvironment(deleteId);
          setDeleteId(null);
          showNotification('success', t('已彻底删除', 'Deleted permanently'));
        }}
      />

      <ConfirmDialog
        isOpen={cleanupOpen}
        onOpenChange={setCleanupOpen}
        title={t('清理过期环境', 'Clean expired profiles')}
        description={t(
          '将按保留策略自动彻底清理回收站中已过期的环境数据。',
          'Expired profiles in Trash will be permanently removed.'
        )}
        confirmLabel={t('立即清理', 'Clean now')}
        cancelLabel={t('取消', 'Cancel')}
        destructive
        onConfirm={async () => {
          const count = await emptyTrash();
          setCleanupOpen(false);
          showNotification(
            'success',
            t(`已清理 ${count} 个过期环境`, `Cleaned ${count} expired profile(s)`)
          );
        }}
      />
    </div>
  );
}
