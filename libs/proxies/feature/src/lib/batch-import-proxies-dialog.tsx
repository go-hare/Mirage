import type { BatchImportProxiesResult } from '@mirage/shared-util-domain';
import { AppModal, AppSwitch, Button } from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface BatchImportProxiesDialogProps {
  readonly open: boolean;
  readonly text: string;
  readonly prefix: string;
  readonly skipDuplicates: boolean;
  readonly busy: boolean;
  readonly result: BatchImportProxiesResult | null;
  readonly onTextChange: (value: string) => void;
  readonly onPrefixChange: (value: string) => void;
  readonly onSkipDuplicatesChange: (checked: boolean) => void;
  readonly onClose: () => void;
  readonly onImport: () => void;
}

export function BatchImportProxiesDialog({
  open,
  text,
  prefix,
  skipDuplicates,
  busy,
  result,
  onTextChange,
  onPrefixChange,
  onSkipDuplicatesChange,
  onClose,
  onImport,
}: BatchImportProxiesDialogProps) {
  const { t } = useI18n();

  return (
    <AppModal
      isOpen={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t('批量导入代理', 'Batch import proxies')}
      description={t(
        '每行一条链接或节点，自动识别 HTTP、SOCKS5、VLESS、VMess、Trojan、SS、Hysteria2、TUIC 与 Clash YAML。',
        'One URI or node per line. Supports HTTP, SOCKS5, VLESS, VMess, Trojan, SS, Hysteria2, TUIC, and Clash YAML.'
      )}
      size="lg"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={onClose}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('关闭', 'Close')}
          </Button>
          <Button
            type="button"
            isDisabled={busy || !text.trim()}
            onPress={onImport}
            className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
          >
            {busy ? t('导入中', 'Importing') : t('开始导入', 'Import')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <textarea
          value={text}
          onChange={(event) => onTextChange(event.target.value)}
          rows={9}
          placeholder={t(
            '名称 | socks5://user:pass@host:port',
            'Name | socks5://user:pass@host:port'
          )}
          className="ui-input w-full resize-y px-3 py-2.5 font-mono text-[12px] leading-relaxed"
        />

        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('默认名称前缀', 'Default name prefix')}
          </label>
          <input
            type="text"
            value={prefix}
            onChange={(event) => onPrefixChange(event.target.value)}
            className="ui-input h-9 w-full max-w-[240px] px-3 text-ui"
          />
        </div>

        <AppSwitch
          label={t('自动跳过重复节点', 'Skip duplicate nodes')}
          description={t(
            '按协议、服务器地址和端口去重，避免重复导入相同节点。',
            'Deduplicate by protocol, host, and port.'
          )}
          isSelected={skipDuplicates}
          onChange={onSkipDuplicatesChange}
        />

        {result ? (
          <div className="ui-card-muted flex flex-col gap-1.5 p-3 text-ui-xs">
            <div className="font-semibold text-ink">
              {t(
                `成功导入 ${result.imported.length} 条，跳过重复 ${result.skippedDuplicates.length} 条，失败 ${result.errors.length} 条`,
                `Imported ${result.imported.length}, skipped ${result.skippedDuplicates.length}, failed ${result.errors.length}`
              )}
            </div>
            {result.errors.slice(0, 5).map((item) => (
              <div key={item.lineNumber} className="text-danger">
                L{item.lineNumber}: {item.error}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </AppModal>
  );
}
