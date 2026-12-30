import { useState } from 'react';
import type {
  ChromeEnvironment,
  DeleteGroupOptions,
  EnvironmentHealthReport,
  HumanTypingSpeed,
  LaunchConsistencyReport,
} from '@mirage/shared-util-domain';
import { environmentApi } from '@mirage/shared-util-desktop';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { AppModal, Button, StatusBadge } from '@mirage/shared-ui';
import { formatGroupLabel, useI18n } from '@mirage/shared-util-i18n';

export function CookieTransferDialog({
  env,
  onClose,
}: {
  readonly env: ChromeEnvironment | null;
  readonly onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const [format, setFormat] = useState<'json' | 'netscape'>('json');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);

  if (!env) return null;

  const handleExport = async () => {
    setBusy(true);
    try {
      const res = await environmentApi.exportCookies(env.id, format);
      setContent(res.content);
      showNotification(
        'success',
        t(`已导出 ${res.count} 条 Cookie`, `Exported ${res.count} cookies`)
      );
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!content.trim()) return;
    setBusy(true);
    try {
      const res = await environmentApi.importCookies(env.id, content);
      showNotification(
        'success',
        t(
          `已导入 ${res.importedCount} 条 Cookie`,
          `Imported ${res.importedCount} cookies`
        )
      );
      onClose();
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppModal
      isOpen
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t(`Cookie 管理 · ${env.name}`, `Cookies · ${env.name}`)}
      size="lg"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={() => {
              void handleExport();
            }}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('导出', 'Export')}
          </Button>
          <Button
            type="button"
            isDisabled={busy || !content.trim()}
            onPress={() => {
              void handleImport();
            }}
            className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('导入', 'Import')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <select
          value={format}
          onChange={(event) =>
            setFormat(event.target.value as 'json' | 'netscape')
          }
          className="ui-input h-8 w-40 px-2.5 text-ui-xs"
        >
          <option value="json">JSON</option>
          <option value="netscape">Netscape</option>
        </select>
        <textarea
          value={content}
          onChange={(event) => setContent(event.target.value)}
          rows={10}
          placeholder={t(
            '粘贴 JSON 或 Netscape 格式 Cookie，或点击导出读取当前环境',
            'Paste JSON or Netscape cookies, or click Export'
          )}
          className="ui-input w-full resize-y px-3 py-2.5 font-mono text-[12px]"
        />
      </div>
    </AppModal>
  );
}

export function HumanTypingDialog({
  env,
  onClose,
}: {
  readonly env: ChromeEnvironment | null;
  readonly onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const [text, setText] = useState('');
  const [speed, setSpeed] = useState<HumanTypingSpeed>('normal');
  const [delay, setDelay] = useState(2);
  const [pressEnter, setPressEnter] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!env) return null;

  const handleRun = async () => {
    if (!text) return;
    setBusy(true);
    try {
      const res = await environmentApi.typeAsHuman(env.id, {
        text,
        speed,
        startDelaySeconds: delay,
        pressEnterAfter: pressEnter,
      });
      showNotification(
        res.aborted ? 'warning' : 'success',
        res.aborted
          ? t('拟人输入已中断', 'Typing aborted')
          : t(
              `已输入 ${res.characterCount} 个字符`,
              `Typed ${res.characterCount} characters`
            )
      );
      onClose();
    } catch (error) {
      showNotification('error', formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppModal
      isOpen
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t(`拟人输入 · ${env.name}`, `Type as human · ${env.name}`)}
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onPress={onClose}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('取消', 'Cancel')}
          </Button>
          <Button
            type="button"
            isDisabled={busy || !text}
            onPress={() => {
              void handleRun();
            }}
            className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
          >
            {busy ? t('输入中', 'Typing') : t('开始输入', 'Start typing')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={5}
          placeholder={t('输入要逐字发送到当前焦点表单的文本', 'Text to type into the focused field')}
          className="ui-input w-full px-3 py-2.5 text-ui"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <select
            value={speed}
            onChange={(event) =>
              setSpeed(event.target.value as HumanTypingSpeed)
            }
            className="ui-input h-9 px-3 text-ui"
          >
            <option value="careful">{t('细致', 'Careful')}</option>
            <option value="normal">{t('自然', 'Normal')}</option>
            <option value="fast">{t('较快', 'Fast')}</option>
          </select>
          <input
            type="number"
            min={0}
            max={10}
            value={delay}
            onChange={(event) => setDelay(Number(event.target.value) || 0)}
            className="ui-input h-9 px-3 text-ui tabular-nums"
          />
        </div>
        <label className="flex items-center gap-2 text-ui-xs text-ink-secondary">
          <input
            type="checkbox"
            checked={pressEnter}
            onChange={(event) => setPressEnter(event.target.checked)}
            className="accent-brand-violet"
          />
          <span>{t('输入结束后自动按回车', 'Press Enter after typing')}</span>
        </label>
      </div>
    </AppModal>
  );
}

export function EnvironmentHealthDialog({
  env,
  report,
  mode = 'inspect',
  onClose,
  onConfirmLaunch,
}: {
  readonly env: ChromeEnvironment | null;
  readonly report: EnvironmentHealthReport | null;
  readonly mode?: 'inspect' | 'launch';
  readonly onClose: () => void;
  readonly onConfirmLaunch?: () => void;
}) {
  const { t } = useI18n();
  if (!env) return null;

  const canConfirmLaunch =
    mode === 'launch' &&
    Boolean(onConfirmLaunch) &&
    report !== null &&
    report.overall !== 'fail';

  return (
    <AppModal
      isOpen
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t(`安全自检 · ${env.name}`, `Safety check · ${env.name}`)}
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onPress={onClose}
            className="h-9 rounded-[10px] border border-line bg-surface px-4 text-[13px] font-medium text-ink-secondary shadow-xs transition-colors hover:bg-surface-hover"
          >
            {t('关闭', 'Close')}
          </Button>
          {canConfirmLaunch && onConfirmLaunch ? (
            <Button
              type="button"
              onPress={onConfirmLaunch}
              className="h-9 rounded-[10px] bg-[#2563EB] px-4 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-[#1D4ED8]"
            >
              {t('继续启动', 'Launch now')}
            </Button>
          ) : null}
        </>
      }
    >
      {!report ? (
        <div className="py-6 text-center text-ui-xs text-ink-muted">
          {t('正在执行五项安全检查', 'Running safety checks')}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {report.items.map((item) => (
            <div
              key={item.id}
              className="ui-card-muted flex items-start justify-between gap-3 p-3 text-ui-xs"
            >
              <div className="min-w-0">
                <div className="font-semibold text-ink">{item.label}</div>
                <div className="mt-0.5 text-ink-muted">{item.detail}</div>
              </div>
              <StatusBadge
                label={item.status.toUpperCase()}
                tone={
                  item.status === 'pass'
                    ? 'online'
                    : item.status === 'warn'
                      ? 'warn'
                      : 'danger'
                }
              />
            </div>
          ))}
        </div>
      )}
    </AppModal>
  );
}

export function LaunchGuardDialog({
  env,
  report,
  onCancel,
  onForceLaunch,
}: {
  readonly env: ChromeEnvironment | null;
  readonly report: LaunchConsistencyReport | null;
  readonly onCancel: () => void;
  readonly onForceLaunch: () => void;
}) {
  const { t } = useI18n();
  if (!env || !report) return null;

  return (
    <AppModal
      isOpen
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      title={t(`启动一致性提示 · ${env.name}`, `Launch guard · ${env.name}`)}
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onPress={onCancel}
            className="h-9 rounded-[10px] border border-line bg-surface px-4 text-[13px] font-medium text-ink-secondary shadow-xs transition-colors hover:bg-surface-hover"
          >
            {t('取消', 'Cancel')}
          </Button>
          <Button
            type="button"
            onPress={onForceLaunch}
            className="h-9 rounded-[10px] bg-[#2563EB] px-4 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-[#1D4ED8]"
          >
            {t('仍然启动', 'Launch anyway')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2 text-ui-xs">
        {report.issues.map((issue) => (
          <div
            key={issue.id}
            className="ui-card-muted p-3 text-ink-secondary"
          >
            <div className="font-semibold text-ink">{issue.title}</div>
            <div className="mt-0.5 text-ink-muted">{issue.detail}</div>
          </div>
        ))}
      </div>
    </AppModal>
  );
}

export function RenameGroupDialog({
  groupName,
  onCancel,
  onConfirm,
}: {
  readonly groupName: string | null;
  readonly onCancel: () => void;
  readonly onConfirm: (oldName: string, newName: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [nextName, setNextName] = useState(groupName || '');
  if (!groupName) return null;

  return (
    <AppModal
      isOpen
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      title={t('重命名分组', 'Rename group')}
      size="sm"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onPress={onCancel}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('取消', 'Cancel')}
          </Button>
          <Button
            type="button"
            isDisabled={!nextName.trim() || nextName.trim() === groupName}
            onPress={() => {
              void onConfirm(groupName, nextName.trim());
            }}
            className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('确认', 'Rename')}
          </Button>
        </>
      }
    >
      <input
        type="text"
        value={nextName}
        onChange={(event) => setNextName(event.target.value)}
        className="ui-input h-9 w-full px-3 text-ui"
      />
    </AppModal>
  );
}

export function DeleteGroupDialog({
  groupName,
  availableTargetGroups,
  onCancel,
  onConfirm,
}: {
  readonly groupName: string | null;
  readonly availableTargetGroups: readonly string[];
  readonly onCancel: () => void;
  readonly onConfirm: (options: DeleteGroupOptions) => Promise<void>;
}) {
  const { locale, t } = useI18n();
  const [target, setTarget] = useState(availableTargetGroups[0] || '默认分组');
  if (!groupName) return null;

  const displayGroupName = formatGroupLabel(groupName, locale);

  return (
    <AppModal
      isOpen
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      title={t(`删除分组 · ${groupName}`, `Delete group · ${displayGroupName}`)}
      size="sm"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onPress={onCancel}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('取消', 'Cancel')}
          </Button>
          <Button
            type="button"
            onPress={() => {
              void onConfirm({ action: 'move', targetGroup: target });
            }}
            className="ui-btn-danger h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('移动并删除', 'Move and delete')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2 text-ui-xs text-ink-secondary">
        <p>{t('将组内环境移动到：', 'Move profiles to:')}</p>
        <select
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          className="ui-input h-9 w-full px-3 text-ui"
        >
          {availableTargetGroups.map((g) => (
            <option key={g} value={g}>
              {formatGroupLabel(g, locale)}
            </option>
          ))}
        </select>
      </div>
    </AppModal>
  );
}
