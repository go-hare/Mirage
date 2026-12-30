import type { FormEvent } from 'react';
import type {
  NetworkInterfaceOption,
  ProxyEditorState,
  ProxyIpVersion,
} from '@mirage/shared-util-domain';
import { AppDrawer, Button, cn } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';
import { ProxyEditorModeFields } from './proxy-editor-modes';

export interface ProxyEditorDrawerProps {
  readonly editor: ProxyEditorState | null;
  readonly onChange: (next: ProxyEditorState) => void;
  readonly onClose: () => void;
  readonly onSubmit: (event: FormEvent) => void;
  readonly onTransferToBatch?: (text: string) => void;
  readonly formError: string;
  readonly busy: boolean;
  readonly networkInterfaces: readonly NetworkInterfaceOption[];
  readonly loadingInterfaces: boolean;
  readonly onRefreshInterfaces: () => void;
}

const MODE_TABS: readonly {
  readonly id: ProxyEditorState['mode'];
  readonly zh: string;
  readonly en: string;
}[] = [
  { id: 'paste', zh: '粘贴导入', en: 'Paste' },
  { id: 'simple', zh: '手动填写', en: 'Manual' },
  { id: 'direct', zh: '本机直连', en: 'Direct' },
];

export function ProxyEditorDrawer({
  editor,
  onChange,
  onClose,
  onSubmit,
  onTransferToBatch,
  formError,
  busy,
  networkInterfaces,
  loadingInterfaces,
  onRefreshInterfaces,
}: ProxyEditorDrawerProps) {
  const { t } = useI18n();
  if (!editor) return null;

  const isEditing = Boolean(editor.id);

  return (
    <AppDrawer
      open
      mode="overlay"
      widthClassName="w-[460px] max-w-[94vw]"
      title={
        isEditing
          ? t('编辑代理配置', 'Edit proxy')
          : t('新建代理', 'Add proxy')
      }
      subtitle={t(
        '所有凭据通过系统密钥链加密保存，严禁直连回退',
        'Credentials are encrypted via OS keychain with Fail-Closed protection'
      )}
      onClose={onClose}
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
            type="submit"
            form="mirage-proxy-editor-form"
            isDisabled={busy}
            className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
          >
            {busy
              ? t('保存中', 'Saving')
              : t('保存代理', 'Save proxy')}
          </Button>
        </>
      }
    >
      <form
        id="mirage-proxy-editor-form"
        onSubmit={onSubmit}
        className="flex flex-col gap-4"
      >
        <div
          role="tablist"
          aria-label={t('代理录入模式', 'Proxy entry mode')}
          className="grid grid-cols-3 gap-1 rounded-control bg-surface-muted p-1"
        >
          {MODE_TABS.map((tab) => {
            const active = editor.mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={Boolean(editor.isBuiltin) && tab.id !== 'direct'}
                onClick={() => onChange({ ...editor, mode: tab.id })}
                className={cn(
                  'h-7 cursor-pointer rounded-chip text-ui-xs font-medium transition-colors disabled:opacity-40',
                  active
                    ? 'bg-surface text-ink shadow-card'
                    : 'text-ink-secondary hover:text-ink'
                )}
              >
                {t(tab.zh, tab.en)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('代理名称', 'Display name')}
          </label>
          <input
            type="text"
            value={editor.name}
            onChange={(event) =>
              onChange({ ...editor, name: event.target.value })
            }
            placeholder={t('例如：美国住宅节点', 'For example: US Residential')}
            className="ui-input h-9 w-full px-3 text-ui"
          />
        </div>

        <ProxyEditorModeFields
          editor={editor}
          onChange={onChange}
          networkInterfaces={networkInterfaces}
          loadingInterfaces={loadingInterfaces}
          onRefreshInterfaces={onRefreshInterfaces}
          onTransferToBatch={onTransferToBatch}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1.5">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('出口 IP 偏好', 'Exit IP preference')}
            </label>
            <select
              value={editor.ipVersion}
              onChange={(event) =>
                onChange({
                  ...editor,
                  ipVersion: event.target.value as ProxyIpVersion,
                })
              }
              className="ui-input h-9 w-full px-3 text-ui"
            >
              <option value="dual">{t('双栈优先', 'Dual stack')}</option>
              <option value="ipv4">{t('仅 IPv4', 'IPv4 only')}</option>
              <option value="ipv6">{t('仅 IPv6', 'IPv6 only')}</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('IP 轮换地址（可选）', 'Rotation URL (optional)')}
            </label>
            <input
              type="url"
              value={editor.rotationUrl}
              onChange={(event) =>
                onChange({ ...editor, rotationUrl: event.target.value })
              }
              placeholder="https://..."
              className="ui-input h-9 w-full px-3 text-ui"
            />
          </div>
        </div>

        {formError ? (
          <div
            role="alert"
            className="rounded-chip bg-danger-bg px-3 py-2 text-ui-xs text-danger"
          >
            {formError}
          </div>
        ) : null}
      </form>
    </AppDrawer>
  );
}
