import { useMemo, useState } from 'react';
import {
  parseManualProxyInput,
  type ManagedProxy,
  type ProxyIpVersion,
  type ProxySubscription,
} from '@mirage/shared-util-domain';
import {
  formatDesktopError,
  useNotificationStore,
} from '@mirage/shared-data-access-ui';
import { useProxyStore } from '@mirage/proxies-data-access';
import {
  AppModal,
  AppSelect,
  Button,
  Checkbox,
  Input,
  TextArea,
  cn,
} from '@mirage/shared-ui';
import { useI18n } from '@mirage/shared-util-i18n';

export interface AddProxyOrSubscriptionModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSubscriptionCreated?: (subscription: ProxySubscription) => void;
  readonly onProxyCreated?: (proxy: ManagedProxy) => void;
}

type ModalTab = 'subscription' | 'manual';

function detectSourceKind(raw: string): 'empty' | 'remote' | 'inline' {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 1 && /^https?:\/\//i.test(lines[0])) {
    try {
      const parsed = new URL(lines[0]);
      if (parsed.username || parsed.password) return 'inline';
      if (
        parsed.port &&
        (parsed.pathname === '/' || !parsed.pathname) &&
        !parsed.search
      ) {
        return 'inline';
      }
      return 'remote';
    } catch {
      return 'inline';
    }
  }
  return 'inline';
}

export function AddProxyOrSubscriptionModal({
  open,
  onClose,
  onSubscriptionCreated,
  onProxyCreated,
}: AddProxyOrSubscriptionModalProps) {
  const { locale, t } = useI18n();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const addSubscription = useProxyStore((s) => s.addSubscription);
  const saveProxy = useProxyStore((s) => s.saveProxy);

  const [tab, setTab] = useState<ModalTab>('subscription');
  const [name, setName] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [useGlobalProxy, setUseGlobalProxy] = useState(true);

  const [protocol, setProtocol] = useState<'http' | 'https' | 'socks5'>('socks5');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('1080');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [ipVersion, setIpVersion] = useState<ProxyIpVersion>('dual');

  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [autoDetectedSummary, setAutoDetectedSummary] = useState('');

  const detectedKind = useMemo(() => detectSourceKind(sourceText), [sourceText]);

  const applyManualProxyInput = (raw: string): boolean => {
    const parsed = parseManualProxyInput(raw);
    if (!parsed) return false;
    if (parsed.protocol) {
      setProtocol(parsed.protocol);
    }
    setHost(parsed.host);
    setPort(String(parsed.port));
    if (parsed.username !== undefined) {
      setUsername(parsed.username);
    }
    if (parsed.password !== undefined) {
      setPassword(parsed.password);
    }
    if (!name.trim()) {
      setName(parsed.suggestedName || `${parsed.host}:${parsed.port}`);
    }
    const protoLabel = (parsed.protocol ?? protocol).toUpperCase();
    setAutoDetectedSummary(
      t(
        `已自动识别：${protoLabel} · ${parsed.host}:${parsed.port}`,
        `Auto-filled: ${protoLabel} · ${parsed.host}:${parsed.port}`
      )
    );
    setErrorText('');
    return true;
  };

  const resetForm = () => {
    setName('');
    setSourceText('');
    setHost('');
    setPort('1080');
    setUsername('');
    setPassword('');
    setErrorText('');
    setAutoDetectedSummary('');
    setTab('subscription');
  };

  const handleSubmit = async () => {
    setErrorText('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorText(t('请填写名称', 'Please enter a name'));
      return;
    }

    setBusy(true);
    try {
      if (tab === 'subscription') {
        if (!sourceText.trim()) {
          setErrorText(
            t(
              '请填写订阅链接或节点文本',
              'Please paste a subscription URL or node links'
            )
          );
          return;
        }
        const result = await addSubscription({
          name: trimmedName,
          input: sourceText.trim(),
          useGlobalProxy,
        });
        const sync = result.syncResult;
        showNotification(
          'success',
          t(
            `已导入 ${sync?.totalNodes ?? result.subscription.nodeCount} 个节点`,
            `Imported ${sync?.totalNodes ?? result.subscription.nodeCount} nodes`
          )
        );
        onSubscriptionCreated?.(result.subscription);
        resetForm();
        onClose();
        return;
      }

      const numericPort = Number(port);
      if (
        !host.trim() ||
        !Number.isInteger(numericPort) ||
        numericPort < 1 ||
        numericPort > 65535
      ) {
        setErrorText(
          t('请填写有效的服务器地址和端口', 'Enter a valid host and port')
        );
        return;
      }
      const saved = await saveProxy({
        name: trimmedName,
        mode: 'simple',
        protocol,
        host: host.trim(),
        port: numericPort,
        username: username.trim(),
        ...(password ? { password } : {}),
        ipVersion,
      });
      showNotification('success', t('节点已保存', 'Node saved'));
      onProxyCreated?.(saved);
      resetForm();
      onClose();
    } catch (error) {
      setErrorText(formatDesktopError(error, locale));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppModal
      isOpen={open}
      onOpenChange={(next) => {
        if (!next && !busy) {
          setErrorText('');
          onClose();
        }
      }}
      title={t('添加订阅', 'Add subscription')}
      description={t(
        '填写订阅链接或直接粘贴节点链接，所有凭据经系统密钥链加密保存。',
        'Paste a subscription URL or node links. Credentials are encrypted via OS keychain.'
      )}
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={() => {
              setErrorText('');
              onClose();
            }}
            className="h-8.5 rounded-[10px] border border-line bg-surface px-4 text-[12.5px] font-medium text-ink transition-colors hover:bg-surface-muted"
          >
            {t('取消', 'Cancel')}
          </Button>
          <Button
            type="button"
            isDisabled={busy}
            onPress={() => {
              void handleSubmit();
            }}
            className="inline-flex h-8.5 cursor-pointer items-center justify-center rounded-[10px] bg-[#2563EB] px-5 text-[12.5px] font-semibold text-white shadow-xs transition-colors hover:bg-[#1D4ED8] disabled:opacity-55"
          >
            {busy
              ? t('处理中', 'Working')
              : tab === 'subscription'
                ? t('解析并保存', 'Import')
                : t('保存节点', 'Save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div
          role="tablist"
          aria-label={t('录入方式', 'Entry mode')}
          className="grid grid-cols-2 gap-1 rounded-[10px] bg-surface-muted p-1"
        >
          {(
            [
              ['subscription', '订阅与节点链接', 'Subscription or links'],
              ['manual', '手动代理', 'Manual proxy'],
            ] as const
          ).map(([id, zh, en]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setErrorText('');
                setAutoDetectedSummary('');
              }}
              className={cn(
                'h-7 cursor-pointer rounded-[7px] text-ui-xs font-medium transition-colors',
                tab === id
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-ink-secondary hover:text-ink'
              )}
            >
              {t(zh, en)}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('名称', 'Name')}
          </label>
          <Input
            fullWidth
            variant="secondary"
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setErrorText('');
            }}
            onPaste={(event) => {
              if (tab !== 'manual') return;
              const pasted = event.clipboardData.getData('text');
              if (applyManualProxyInput(pasted)) {
                event.preventDefault();
              }
            }}
            placeholder={
              tab === 'subscription'
                ? t('例如：机场 A', 'For example: Airport A')
                : t('例如：美国住宅出口', 'For example: US Residential')
            }
            className="h-9 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 !text-[12.5px] text-ink shadow-none"
          />
        </div>

        {tab === 'subscription' ? (
          <>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-ui-xs font-medium text-ink-secondary">
                  {t('订阅链接或节点内容', 'Subscription URL or node text')}
                </label>
                {detectedKind !== 'empty' ? (
                  <span className="rounded-full bg-brand-violet-soft px-2 py-0.5 text-[10px] font-medium text-brand-violet">
                    {detectedKind === 'remote'
                      ? t('远程订阅', 'Remote URL')
                      : t('本机节点组', 'Inline nodes')}
                  </span>
                ) : null}
              </div>
              <TextArea
                fullWidth
                variant="secondary"
                value={sourceText}
                onChange={(event) => {
                  setSourceText(event.target.value);
                  setErrorText('');
                }}
                rows={5}
                spellCheck={false}
                placeholder={t(
                  'https://... 或直接粘贴 vless:// vmess:// trojan:// ss:// hy2:// tuic:// socks5:// 链接',
                  'https://... or paste vless:// vmess:// trojan:// ss:// hy2:// tuic:// socks5:// links'
                )}
                className="ui-scrollbar block w-full resize-none !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-2 font-mono !text-[12px] leading-relaxed text-ink shadow-none"
              />
            </div>

            {detectedKind === 'remote' ? (
              <Checkbox
                isSelected={useGlobalProxy}
                onChange={setUseGlobalProxy}
              >
                <Checkbox.Content className="inline-flex cursor-pointer items-center gap-2 text-ui-xs text-ink-secondary">
                  <Checkbox.Control className="border-line-strong bg-surface">
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span>
                    {t(
                      '拉取时使用全局代理或系统代理（取消勾选则直连）',
                      'Use global or system proxy when fetching (uncheck for direct)'
                    )}
                  </span>
                </Checkbox.Content>
              </Checkbox>
            ) : null}
          </>
        ) : (
          <>
            <div className="grid grid-cols-[100px_1fr_92px] gap-2">
              <div className="flex flex-col gap-1">
                <label className="text-ui-xs font-medium text-ink-secondary">
                  {t('协议', 'Protocol')}
                </label>
                <AppSelect
                  ariaLabel={t('协议', 'Protocol')}
                  value={protocol}
                  triggerClassName="h-9 min-h-9"
                  options={[
                    { value: 'socks5', label: 'SOCKS5' },
                    { value: 'http', label: 'HTTP' },
                    { value: 'https', label: 'HTTPS' },
                  ]}
                  onChange={(nextValue) =>
                    setProtocol(nextValue as 'http' | 'https' | 'socks5')
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-ui-xs font-medium text-ink-secondary">
                  {t('服务器', 'Host')}
                </label>
                <Input
                  fullWidth
                  variant="secondary"
                  type="text"
                  value={host}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    if (!applyManualProxyInput(nextValue)) {
                      setHost(nextValue);
                      setAutoDetectedSummary('');
                    }
                  }}
                  placeholder="203.0.113.10"
                  spellCheck={false}
                  className="h-9 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 font-mono !text-[12.5px] text-ink shadow-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-ui-xs font-medium text-ink-secondary">
                  {t('端口', 'Port')}
                </label>
                <Input
                  fullWidth
                  variant="secondary"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(event) => setPort(event.target.value)}
                  className="h-9 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 font-mono !text-[12.5px] tabular-nums text-ink shadow-none"
                />
              </div>
            </div>

            <p
              className={cn(
                'text-[11px] leading-relaxed',
                autoDetectedSummary
                  ? 'font-medium text-emerald-600 dark:text-emerald-400'
                  : 'text-ink-muted'
              )}
            >
              {autoDetectedSummary ||
                t(
                  '支持在服务器框直接粘贴 socks5://user:pass@host:port、host:port:user:pass 或 host:port 自动识别填充',
                  'Paste socks5://user:pass@host:port, host:port:user:pass, or host:port into Host to auto-fill'
                )}
            </p>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label className="text-ui-xs font-medium text-ink-secondary">
                  {t('用户名（可选）', 'Username (optional)')}
                </label>
                <Input
                  fullWidth
                  variant="secondary"
                  type="text"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  onPaste={(event) => {
                    const pasted = event.clipboardData.getData('text');
                    if (applyManualProxyInput(pasted)) {
                      event.preventDefault();
                    }
                  }}
                  className="h-9 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 !text-[12.5px] text-ink shadow-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-ui-xs font-medium text-ink-secondary">
                  {t('密码（可选）', 'Password (optional)')}
                </label>
                <Input
                  fullWidth
                  variant="secondary"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onPaste={(event) => {
                    const pasted = event.clipboardData.getData('text');
                    if (applyManualProxyInput(pasted)) {
                      event.preventDefault();
                    }
                  }}
                  className="h-9 !rounded-[9px] border border-line bg-surface-muted/75 !px-2.5 !py-0 !text-[12.5px] text-ink shadow-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-ui-xs font-medium text-ink-secondary">
                {t('出口 IP 偏好', 'IP preference')}
              </label>
              <AppSelect
                ariaLabel={t('出口 IP 偏好', 'IP preference')}
                value={ipVersion}
                className="w-40"
                triggerClassName="h-9 min-h-9"
                options={[
                  { value: 'dual', label: t('双栈自动', 'Dual stack') },
                  { value: 'ipv4', label: 'IPv4' },
                  { value: 'ipv6', label: 'IPv6' },
                ]}
                onChange={(nextValue) =>
                  setIpVersion(nextValue as ProxyIpVersion)
                }
              />
            </div>
          </>
        )}

        {errorText ? (
          <div className="rounded-item border border-danger/25 bg-danger-bg px-3 py-2 text-ui-xs text-danger">
            {errorText}
          </div>
        ) : null}
      </div>
    </AppModal>
  );
}
