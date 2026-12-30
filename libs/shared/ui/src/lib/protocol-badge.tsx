import { cn } from './cn';

export interface ProtocolBadgeProps {
  readonly protocol: string;
  readonly className?: string;
}

const PROTOCOL_META: Record<string, { label: string; className: string }> = {
  vless: {
    label: 'VLESS',
    className: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  },
  vmess: {
    label: 'VMess',
    className: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  },
  trojan: {
    label: 'Trojan',
    className: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  },
  shadowsocks: {
    label: 'SS',
    className: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
  ss: {
    label: 'SS',
    className: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
  hysteria2: {
    label: 'Hy2',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  hy2: {
    label: 'Hy2',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  tuic: {
    label: 'TUIC',
    className: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  },
  socks5: {
    label: 'SOCKS5',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  socks: {
    label: 'SOCKS',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  http: {
    label: 'HTTP',
    className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  https: {
    label: 'HTTPS',
    className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  direct: {
    label: 'Direct',
    className: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  },
};

export function ProtocolBadge({ protocol, className }: ProtocolBadgeProps) {
  const key = String(protocol || '').trim().toLowerCase();
  const meta = PROTOCOL_META[key] || {
    label: (protocol || 'PROXY').toUpperCase(),
    className: 'bg-surface-muted text-ink-secondary',
  };

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap',
        meta.className,
        className
      )}
    >
      {meta.label}
    </span>
  );
}
