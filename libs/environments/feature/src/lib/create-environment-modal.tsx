import { useState } from 'react';
import {
  normalizeEnvironmentTags,
  type BatchCreateEnvironmentsInput,
  type BrowserEngineType,
  type FingerprintConfig,
  type ManagedProxy,
  type ProxySubscription,
} from '@mirage/shared-util-domain';
import { AppModal, Button, NodePickerPopover } from '@mirage/shared-ui';
import { formatGroupLabel, useI18n } from '@mirage/shared-util-i18n';
import { DESKTOP_DEVICE_PRESETS } from './device-presets';

export interface CreateEnvironmentModalProps {
  readonly open: boolean;
  readonly groups: readonly string[];
  readonly defaultGroup: string;
  readonly managedProxies: readonly ManagedProxy[];
  readonly subscriptions?: readonly ProxySubscription[];
  readonly hasFingerprintKernel: boolean;
  readonly onClose: () => void;
  readonly onCreateSingle: (
    name: string,
    groupName: string,
    notes: string,
    options?: {
      browserEngine?: BrowserEngineType;
      fingerprintConfig?: Partial<FingerprintConfig>;
      proxyId?: string;
      tags?: string[];
    }
  ) => Promise<void>;
  readonly onCreateBatch: (
    payload: BatchCreateEnvironmentsInput
  ) => Promise<void>;
}

export function CreateEnvironmentModal({
  open,
  groups,
  defaultGroup,
  managedProxies,
  subscriptions = [],
  onClose,
  onCreateSingle,
  onCreateBatch,
}: CreateEnvironmentModalProps) {
  const { locale, t } = useI18n();
  const [name, setName] = useState('');
  const [count, setCount] = useState(1);
  const [startNumber, setStartNumber] = useState(1);
  const [groupName, setGroupName] = useState(
    defaultGroup && defaultGroup !== '用户分组' ? defaultGroup : groups[0] || '默认分组'
  );
  const [proxyMode, setProxyMode] = useState<'none' | 'single' | 'sequential'>(
    'none'
  );
  const [proxyId, setProxyId] = useState('');
  const [devicePresetId, setDevicePresetId] = useState('auto');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const tags = normalizeEnvironmentTags(tagsText);
      if (count > 1) {
        await onCreateBatch({
          namePrefix: name.trim(),
          groupName,
          count: Math.min(50, Math.max(2, count)),
          startNumber: Math.max(1, startNumber),
          notes,
          browserEngine: 'fingerprint-chromium',
          proxyMode,
          proxyIds:
            proxyMode === 'single' && proxyId
              ? [proxyId]
              : proxyMode === 'sequential'
                ? managedProxies.map((p) => p.id)
                : undefined,
          tags,
        });
      } else {
        const selectedPreset = DESKTOP_DEVICE_PRESETS.find(
          (item) => item.id === devicePresetId
        );
        await onCreateSingle(name.trim(), groupName, notes, {
          browserEngine: 'fingerprint-chromium',
          ...(selectedPreset
            ? {
                fingerprintConfig: {
                  platform: selectedPreset.platform,
                  platformVersion: selectedPreset.platformVersion,
                  brand: selectedPreset.brand,
                  hardwareConcurrency: selectedPreset.hardwareConcurrency,
                  windowSize: { ...selectedPreset.windowSize },
                },
              }
            : {}),
          proxyId: proxyMode === 'single' && proxyId ? proxyId : undefined,
          tags,
        });
      }
      setName('');
      setCount(1);
      setDevicePresetId('auto');
      setNotes('');
      setTagsText('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppModal
      isOpen={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={count > 1 ? t('批量新建环境', 'Batch create profiles') : t('新建环境', 'New profile')}
      description={t(
        '每个环境拥有独立的本地目录、Cookie 与 32-bit 确定性指纹种子。',
        'Each profile gets an isolated directory, cookies, and deterministic 32-bit fingerprint seed.'
      )}
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            isDisabled={busy}
            onPress={onClose}
            className="ui-btn-secondary h-9 rounded-control px-4 text-ui font-medium"
          >
            {t('取消', 'Cancel')}
          </Button>
          <Button
            type="button"
            isDisabled={busy || !name.trim()}
            onPress={() => {
              void handleSubmit();
            }}
            className="ui-btn-primary h-9 rounded-control px-4 text-ui font-medium"
          >
            {busy ? t('创建中', 'Creating') : t('创建环境', 'Create')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {count > 1
              ? t('名称前缀', 'Name prefix')
              : t('环境名称', 'Profile name')}
          </label>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={count > 1 ? 'Store-' : t('例如：美国-工作', 'For example: US-Work')}
            className="ui-input h-9 w-full px-3 text-ui"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-ui-xs text-ink-secondary">
          <input
            type="checkbox"
            checked={count > 1}
            onChange={(event) => setCount(event.target.checked ? 2 : 1)}
            className="h-3.5 w-3.5 rounded accent-brand-violet"
          />
          <span>{t('批量创建多个环境', 'Create multiple profiles')}</span>
        </label>

        {count > 1 ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label className="text-ui-xs font-medium text-ink-secondary">
                {t('数量', 'Quantity')}
              </label>
              <input
                type="number"
                min={2}
                max={50}
                value={count}
                onChange={(event) =>
                  setCount(Math.min(50, Math.max(2, Number(event.target.value) || 2)))
                }
                className="ui-input h-9 w-full px-3 text-ui tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-ui-xs font-medium text-ink-secondary">
                {t('起始编号', 'Start number')}
              </label>
              <input
                type="number"
                min={1}
                value={startNumber}
                onChange={(event) =>
                  setStartNumber(Math.max(1, Number(event.target.value) || 1))
                }
                className="ui-input h-9 w-full px-3 text-ui tabular-nums"
              />
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('所属分组', 'Group')}
          </label>
          <select
            value={groupName}
            onChange={(event) => setGroupName(event.target.value)}
            className="ui-input h-9 w-full px-3 text-ui"
          >
            {Array.from(new Set(['默认分组', ...groups])).map((g) => (
              <option key={g} value={g}>
                {formatGroupLabel(g, locale)}
              </option>
            ))}
          </select>
        </div>

        {count === 1 ? (
          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('设备模拟预设', 'Device preset')}
            </label>
            <select
              value={devicePresetId}
              onChange={(event) => setDevicePresetId(event.target.value)}
              className="ui-input h-9 w-full px-3 text-ui"
            >
              <option value="auto">
                {t('自动生成随机桌面配置', 'Random desktop profile')}
              </option>
              {DESKTOP_DEVICE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {t(preset.labelZh, preset.labelEn)}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1">
            <label className="text-ui-xs font-medium text-ink-secondary">
              {t('代理策略', 'Proxy assignment')}
            </label>
            <select
              value={proxyMode}
              onChange={(event) =>
                setProxyMode(
                  event.target.value as 'none' | 'single' | 'sequential'
                )
              }
              className="ui-input h-9 w-full px-3 text-ui"
            >
              <option value="none">{t('暂不绑定', 'None')}</option>
              <option value="single">{t('绑定指定代理', 'Single proxy')}</option>
              {count > 1 ? (
                <option value="sequential">
                  {t('按顺序轮询分配', 'Sequential proxies')}
                </option>
              ) : null}
            </select>
          </div>

          {proxyMode === 'single' ? (
            <div className="flex flex-col gap-1">
              <label className="text-ui-xs font-medium text-ink-secondary">
                {t('选择代理', 'Select proxy')}
              </label>
              <NodePickerPopover
                value={proxyId}
                items={managedProxies}
                subscriptions={subscriptions}
                onChange={setProxyId}
                placeholder={t('请选择代理节点', 'Select proxy')}
                noneLabel={t('不绑定代理', 'No proxy bound')}
                searchPlaceholder={t('搜索节点名、服务器或协议', 'Search node, host, protocol')}
                directGroupLabel={t('本机直连', 'Direct connection')}
                standaloneGroupLabel={t('独立代理', 'Standalone proxies')}
                emptyLabel={t('没有匹配的代理节点', 'No matching proxies')}
              />
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('标签（逗号分隔）', 'Tags')}
          </label>
          <input
            type="text"
            value={tagsText}
            onChange={(event) => setTagsText(event.target.value)}
            className="ui-input h-9 w-full px-3 text-ui"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-ui-xs font-medium text-ink-secondary">
            {t('备注', 'Notes')}
          </label>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            className="ui-input w-full resize-y px-3 py-2 text-ui"
          />
        </div>
      </div>
    </AppModal>
  );
}
