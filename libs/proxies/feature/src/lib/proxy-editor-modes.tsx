import { ArrowRight, RefreshCw } from 'lucide-react';
import {
  PROXY_PASTE_PLACEHOLDER,
  PROXY_PASTE_PLACEHOLDER_EN,
  detectPasteProxyFormat,
  extractSuggestedProxyName,
  type DirectDnsPreset,
  type NetworkInterfaceOption,
  type ProxyEditorState,
  type SimpleProxyInput,
} from '@mirage/shared-util-domain';
import { useI18n } from '@mirage/shared-util-i18n';

export interface ProxyEditorModeFieldsProps {
  readonly editor: ProxyEditorState;
  readonly onChange: (next: ProxyEditorState) => void;
  readonly networkInterfaces: readonly NetworkInterfaceOption[];
  readonly loadingInterfaces: boolean;
  readonly onRefreshInterfaces: () => void;
  readonly onTransferToBatch?: (text: string) => void;
}

export function ProxyEditorModeFields({
  editor,
  onChange,
  networkInterfaces,
  loadingInterfaces,
  onRefreshInterfaces,
  onTransferToBatch,
}: ProxyEditorModeFieldsProps) {
  const { isEn, t } = useI18n();

  if (editor.mode === 'paste') {
    const detected = detectPasteProxyFormat(editor.config);
    const suggestedName = extractSuggestedProxyName(editor.config);
    return (
      <div className="flex flex-col gap-2">
        <label className="text-ui-xs font-medium text-ink-secondary">
          {t('节点链接或配置片段', 'Proxy URI or config snippet')}
        </label>
        <textarea
          value={editor.config}
          onChange={(event) =>
            onChange({ ...editor, config: event.target.value })
          }
          rows={9}
          placeholder={isEn ? PROXY_PASTE_PLACEHOLDER_EN : PROXY_PASTE_PLACEHOLDER}
          className="ui-input w-full resize-y px-3 py-2.5 font-mono text-[12px] leading-relaxed"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-ui-xs text-ink-muted">
          <span>
            {detected.kind === 'empty'
              ? t('支持 URI、Clash YAML 与 sing-box JSON', 'Supports URIs, Clash YAML, and sing-box JSON')
              : detected.kind === 'batch'
                ? t(
                    `检测到 ${detected.count ?? 0} 条节点，建议使用批量导入`,
                    `Detected ${detected.count ?? 0} entries; batch import recommended`
                  )
                : t(
                    `已识别：${detected.protocol || detected.kind}`,
                    `Detected: ${detected.protocol || detected.kind}`
                  )}
          </span>
          <div className="flex items-center gap-2">
            {suggestedName && !editor.name.trim() ? (
              <button
                type="button"
                onClick={() => onChange({ ...editor, name: suggestedName })}
                className="cursor-pointer rounded-chip bg-brand-violet-soft px-2 py-0.5 text-ui-xs font-medium text-brand-violet"
              >
                {t(`填入名称：${suggestedName}`, `Use name: ${suggestedName}`)}
              </button>
            ) : null}
            {detected.kind === 'batch' && onTransferToBatch ? (
              <button
                type="button"
                onClick={() => onTransferToBatch(editor.config)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-chip bg-brand-violet-soft px-2 py-0.5 text-ui-xs font-medium text-brand-violet"
              >
                <span>{t('转到批量导入', 'Batch import')}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (editor.mode === 'direct') {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('绑定物理网卡', 'Network interface')}
            </label>
            <button
              type="button"
              disabled={loadingInterfaces}
              onClick={onRefreshInterfaces}
              className="inline-flex cursor-pointer items-center gap-1 text-ui-xs text-brand-violet disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" />
              <span>{t('刷新', 'Refresh')}</span>
            </button>
          </div>
          <select
            value={editor.interfaceName}
            onChange={(event) =>
              onChange({ ...editor, interfaceName: event.target.value })
            }
            className="ui-input h-9 w-full px-3 text-ui"
          >
            <option value="">
              {t('自动选择推荐物理网卡', 'Auto-select recommended interface')}
            </option>
            {networkInterfaces.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name} ({item.description})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('直连 DNS 预设', 'Direct DNS preset')}
          </label>
          <select
            value={editor.dnsPreset}
            onChange={(event) =>
              onChange({
                ...editor,
                dnsPreset: event.target.value as DirectDnsPreset,
              })
            }
            className="ui-input h-9 w-full px-3 text-ui"
          >
            <option value="alidns">AliDNS (223.5.5.5)</option>
            <option value="dnspod">DNSPod (119.29.29.29)</option>
            <option value="cloudflare">Cloudflare (1.1.1.1)</option>
            <option value="google">Google (8.8.8.8)</option>
          </select>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label className="text-ui-xs font-medium text-ink-secondary">
          {t('协议', 'Protocol')}
        </label>
        <select
          value={editor.protocol}
          onChange={(event) =>
            onChange({
              ...editor,
              protocol: event.target.value as SimpleProxyInput['protocol'],
            })
          }
          className="ui-input h-9 w-full px-3 text-ui"
        >
          <option value="socks5">SOCKS5</option>
          <option value="http">HTTP</option>
          <option value="https">HTTPS</option>
        </select>
      </div>

      <div className="grid grid-cols-[1fr_110px] gap-2.5">
        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('服务器地址', 'Server host')}
          </label>
          <input
            type="text"
            value={editor.host}
            onChange={(event) =>
              onChange({ ...editor, host: event.target.value })
            }
            placeholder="proxy.example.com"
            className="ui-input h-9 w-full px-3 text-ui"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('端口', 'Port')}
          </label>
          <input
            type="number"
            min={1}
            max={65535}
            value={editor.port}
            onChange={(event) =>
              onChange({ ...editor, port: event.target.value })
            }
            placeholder="1080"
            className="ui-input h-9 w-full px-3 text-ui tabular-nums"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('用户名（可选）', 'Username (optional)')}
          </label>
          <input
            type="text"
            value={editor.username}
            onChange={(event) =>
              onChange({ ...editor, username: event.target.value })
            }
            className="ui-input h-9 w-full px-3 text-ui"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('密码（可选）', 'Password (optional)')}
          </label>
          <input
            type="password"
            value={editor.password}
            onChange={(event) =>
              onChange({ ...editor, password: event.target.value })
            }
            placeholder={
              editor.hasPassword
                ? t('留空保持原密码', 'Leave blank to keep')
                : ''
            }
            className="ui-input h-9 w-full px-3 text-ui"
          />
        </div>
      </div>
    </div>
  );
}
