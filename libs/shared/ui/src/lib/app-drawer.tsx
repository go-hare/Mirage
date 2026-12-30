import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from './cn';
import { MIRAGE_TOKENS } from './tokens';

export interface AppDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly subtitle?: string;
  readonly mode?: 'overlay' | 'inline';
  readonly widthClassName?: string;
  readonly headerActions?: ReactNode;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

export function AppDrawer({
  open,
  onClose,
  title,
  subtitle,
  mode = 'overlay',
  widthClassName = 'w-[380px] max-w-[92vw]',
  headerActions,
  footer,
  children,
  className,
}: AppDrawerProps) {
  useEffect(() => {
    if (!open || mode !== 'overlay') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, mode, onClose]);

  const panel = (
    <motion.aside
      role={mode === 'overlay' ? 'dialog' : 'complementary'}
      aria-label={title}
      initial={mode === 'overlay' ? { x: 24, opacity: 0 } : { opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={mode === 'overlay' ? { x: 24, opacity: 0 } : { opacity: 0 }}
      transition={{ duration: 0.18, ease: MIRAGE_TOKENS.easing }}
      className={cn(
        'flex h-full min-h-0 flex-col border-l border-line bg-surface/94 backdrop-blur-xl',
        mode === 'overlay'
          ? 'ui-modal-dialog rounded-l-panel rounded-r-none shadow-modal'
          : 'shrink-0',
        widthClassName,
        className
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-ui-base font-semibold text-ink">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-0.5 truncate text-ui-xs text-ink-muted">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {headerActions}
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="ui-modal-close h-7 w-7 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 text-ink">
        {children}
      </div>
      {footer ? (
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3">
          {footer}
        </footer>
      ) : null}
    </motion.aside>
  );

  if (mode === 'inline') {
    return <AnimatePresence>{open ? panel : null}</AnimatePresence>;
  }

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-40 flex justify-end">
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="ui-modal-backdrop fixed inset-0"
          />
          <div className="relative z-10 flex h-full">{panel}</div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
