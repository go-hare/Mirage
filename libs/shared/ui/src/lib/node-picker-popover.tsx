import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Search,
  X,
} from 'lucide-react';
import { Popover } from '@heroui/react';
import { cn } from './cn';
import { ProtocolBadge } from './protocol-badge';

export interface NodePickerItem {
  readonly id: string;
  readonly name: string;
  readonly protocol: string;
  readonly host: string;
  readonly port: number;
  readonly isBuiltin?: boolean;
  readonly subscriptionId?: string;
  readonly subscriptionNodeMissing?: boolean;
}

export interface NodePickerSubscriptionGroup {
  readonly id: string;
  readonly name: string;
}

export interface NodePickerPopoverProps {
  readonly value: string;
  readonly items: readonly NodePickerItem[];
  readonly subscriptions?: readonly NodePickerSubscriptionGroup[];
  readonly onChange: (proxyId: string) => void;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  readonly noneLabel?: string;
  readonly searchPlaceholder?: string;
  readonly directGroupLabel?: string;
  readonly standaloneGroupLabel?: string;
  readonly emptyLabel?: string;
  readonly className?: string;
}

export function NodePickerPopover({
  value,
  items,
  subscriptions = [],
  onChange,
  disabled = false,
  placeholder = 'Select proxy',
  noneLabel = 'No proxy bound',
  searchPlaceholder = 'Search node, host, protocol',
  directGroupLabel = 'Direct connection',
  standaloneGroupLabel = 'Standalone proxies',
  emptyLabel = 'No matching proxies',
  className,
}: NodePickerPopoverProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(
    () => items.find((item) => item.id === value) || null,
    [items, value]
  );

  const subscriptionNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const sub of subscriptions) {
      map.set(sub.id, sub.name);
    }
    return map;
  }, [subscriptions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const subName = item.subscriptionId
        ? subscriptionNameMap.get(item.subscriptionId) || ''
        : '';
      return (
        item.name.toLowerCase().includes(q) ||
        item.protocol.toLowerCase().includes(q) ||
        item.host.toLowerCase().includes(q) ||
        `${item.host}:${item.port}`.toLowerCase().includes(q) ||
        subName.toLowerCase().includes(q)
      );
    });
  }, [items, query, subscriptionNameMap]);

  const grouped = useMemo(() => {
    const directItems = filtered.filter((item) => item.isBuiltin);
    const standaloneItems = filtered.filter(
      (item) => !item.isBuiltin && !item.subscriptionId
    );
    const subMap = new Map<string, NodePickerItem[]>();
    for (const item of filtered) {
      if (!item.subscriptionId) continue;
      const list = subMap.get(item.subscriptionId) || [];
      list.push(item);
      subMap.set(item.subscriptionId, list);
    }
    const subGroups = Array.from(subMap.entries()).map(([subId, nodes]) => ({
      id: subId,
      name: subscriptionNameMap.get(subId) || 'Subscription',
      nodes,
    }));
    return { directItems, subGroups, standaloneItems };
  }, [filtered, subscriptionNameMap]);

  const hasResults =
    grouped.directItems.length > 0 ||
    grouped.subGroups.length > 0 ||
    grouped.standaloneItems.length > 0;

  const handleSelect = (nextId: string) => {
    onChange(nextId);
    setOpen(false);
    setQuery('');
  };

  return (
    <Popover isOpen={open} onOpenChange={(next) => { if (!disabled) setOpen(next); }}>
      <Popover.Trigger
        aria-disabled={disabled || undefined}
        className={cn(
          'ui-input flex h-9 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left text-ui transition-colors outline-none',
          disabled && 'pointer-events-none cursor-not-allowed opacity-55',
          className
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected ? (
            <>
              <span className="truncate font-medium text-ink">
                {selected.name}
              </span>
              <ProtocolBadge protocol={selected.protocol} />
              {selected.subscriptionNodeMissing ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : null}
            </>
          ) : (
            <span className="truncate text-ink-muted">{placeholder}</span>
          )}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
      </Popover.Trigger>

      <Popover.Content
        placement="bottom start"
        className="z-50 w-[360px] max-w-[92vw] overflow-hidden rounded-card border border-line bg-surface p-0 shadow-popover"
      >
        <Popover.Dialog className="outline-none">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-ui-xs text-ink outline-none placeholder:text-ink-muted"
              autoFocus
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="cursor-pointer rounded p-0.5 text-ink-muted hover:text-ink"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </div>

          <div className="max-h-[300px] overflow-y-auto p-1.5">
            {!query ? (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-item px-2.5 py-2 text-left text-ui-xs transition-colors hover:bg-surface-muted"
              >
                <span className="flex items-center gap-2">
                  <Check
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 text-brand-violet',
                      value === '' ? 'opacity-100' : 'opacity-0'
                    )}
                  />
                  <span className="text-ink-secondary">{noneLabel}</span>
                </span>
              </button>
            ) : null}

            {!hasResults ? (
              <div className="py-6 text-center text-ui-xs text-ink-muted">
                {emptyLabel}
              </div>
            ) : null}

            {grouped.directItems.length > 0 ? (
              <PickerSection
                title={directGroupLabel}
                items={grouped.directItems}
                selectedId={value}
                onSelect={handleSelect}
              />
            ) : null}

            {grouped.subGroups.map((group) => (
              <PickerSection
                key={group.id}
                title={`${group.name} · ${group.nodes.length}`}
                items={group.nodes}
                selectedId={value}
                onSelect={handleSelect}
              />
            ))}

            {grouped.standaloneItems.length > 0 ? (
              <PickerSection
                title={standaloneGroupLabel}
                items={grouped.standaloneItems}
                selectedId={value}
                onSelect={handleSelect}
              />
            ) : null}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

function PickerSection({
  title,
  items,
  selectedId,
  onSelect,
}: {
  readonly title: string;
  readonly items: readonly NodePickerItem[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <div className="mt-1.5 first:mt-0">
      <div className="px-2.5 py-1 text-[11px] font-semibold text-ink-subtle">
        {title}
      </div>
      {items.map((item) => {
        const isSelected = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={cn(
              'flex w-full cursor-pointer items-center justify-between gap-2 rounded-item px-2.5 py-1.5 text-left transition-colors',
              isSelected
                ? 'bg-brand-violet-soft/60 text-ink'
                : 'hover:bg-surface-muted'
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Check
                className={cn(
                  'h-3.5 w-3.5 shrink-0 text-brand-violet',
                  isSelected ? 'opacity-100' : 'opacity-0'
                )}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-ui-xs font-medium text-ink">
                    {item.name}
                  </span>
                  {item.subscriptionNodeMissing ? (
                    <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" />
                  ) : null}
                </div>
                {item.host && !item.isBuiltin ? (
                  <div className="truncate font-mono text-[11px] text-ink-muted">
                    {item.host}
                    {item.port ? `:${item.port}` : ''}
                  </div>
                ) : null}
              </div>
            </div>
            <ProtocolBadge protocol={item.protocol} />
          </button>
        );
      })}
    </div>
  );
}
