import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';

export type AppTooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

export interface AppTooltipProps {
  readonly label: string;
  readonly children: ReactNode;
  readonly delay?: number;
  readonly placement?: AppTooltipPlacement;
  readonly className?: string;
}

interface TooltipCoords {
  readonly top: number;
  readonly left: number;
  readonly transform?: string;
}

const TOOLTIP_OFFSET_PX = 6;
const VIEWPORT_MARGIN_PX = 8;
const DEFAULT_WIDTH_PX = 96;
const DEFAULT_HEIGHT_PX = 34;

function clamp(value: number, min: number, max: number): number {
  return max < min ? min : Math.min(Math.max(value, min), max);
}

function getViewportSize() {
  if (typeof window === 'undefined') {
    return { width: 1024, height: 768 };
  }
  return {
    width: window.innerWidth || document.documentElement.clientWidth || 1024,
    height: window.innerHeight || document.documentElement.clientHeight || 768,
  };
}

function computeTooltipCoords(
  rect: DOMRect,
  placement: AppTooltipPlacement,
  measured: { width: number; height: number } | null
): TooltipCoords {
  const viewport = getViewportSize();
  const width = measured?.width || DEFAULT_WIDTH_PX;
  const height = measured?.height || DEFAULT_HEIGHT_PX;
  const maxLeft = viewport.width - width - VIEWPORT_MARGIN_PX;
  const maxTop = viewport.height - height - VIEWPORT_MARGIN_PX;

  let resolved = placement;
  if (placement === 'top' && rect.top - TOOLTIP_OFFSET_PX - height < VIEWPORT_MARGIN_PX) {
    resolved = 'bottom';
  } else if (
    placement === 'bottom' &&
    rect.bottom + TOOLTIP_OFFSET_PX + height > viewport.height - VIEWPORT_MARGIN_PX
  ) {
    resolved = 'top';
  } else if (
    placement === 'left' &&
    rect.left - TOOLTIP_OFFSET_PX - width < VIEWPORT_MARGIN_PX
  ) {
    resolved = 'right';
  } else if (
    placement === 'right' &&
    rect.right + TOOLTIP_OFFSET_PX + width > viewport.width - VIEWPORT_MARGIN_PX
  ) {
    resolved = 'left';
  }

  switch (resolved) {
    case 'bottom':
      return {
        top: clamp(rect.bottom + TOOLTIP_OFFSET_PX, VIEWPORT_MARGIN_PX, maxTop),
        left: clamp(rect.left + rect.width / 2 - width / 2, VIEWPORT_MARGIN_PX, maxLeft),
      };
    case 'left':
      return {
        top: clamp(rect.top + rect.height / 2 - height / 2, VIEWPORT_MARGIN_PX, maxTop),
        left: clamp(rect.left - TOOLTIP_OFFSET_PX - width, VIEWPORT_MARGIN_PX, maxLeft),
      };
    case 'right':
      return {
        top: clamp(rect.top + rect.height / 2 - height / 2, VIEWPORT_MARGIN_PX, maxTop),
        left: clamp(rect.right + TOOLTIP_OFFSET_PX, VIEWPORT_MARGIN_PX, maxLeft),
      };
    case 'top':
    default:
      return {
        top: clamp(rect.top - TOOLTIP_OFFSET_PX - height, VIEWPORT_MARGIN_PX, maxTop),
        left: clamp(rect.left + rect.width / 2 - width / 2, VIEWPORT_MARGIN_PX, maxLeft),
      };
  }
}

export function AppTooltip({
  label,
  children,
  delay = 280,
  placement = 'top',
  className,
}: AppTooltipProps) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const tooltipId = useId();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = tooltipRef.current?.getBoundingClientRect();
    const measured =
      rect && rect.width > 0 && rect.height > 0
        ? { width: rect.width, height: rect.height }
        : null;
    setCoords(computeTooltipCoords(el.getBoundingClientRect(), placement, measured));
  }, [placement]);

  const showNow = useCallback(() => {
    clearTimer();
    updatePosition();
    setOpen(true);
  }, [clearTimer, updatePosition]);

  const scheduleShow = useCallback(() => {
    clearTimer();
    if (delay <= 0) {
      showNow();
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      updatePosition();
      setOpen(true);
    }, delay);
  }, [clearTimer, delay, showNow, updatePosition]);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, label, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePosition]);

  return (
    <span
      ref={triggerRef}
      className="inline-flex"
      onMouseEnter={scheduleShow}
      onMouseLeave={hide}
      onFocus={showNow}
      onBlur={hide}
      onPointerDown={hide}
    >
      {children}
      {open && coords && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={tooltipRef}
              id={tooltipId}
              role="tooltip"
              style={{ top: coords.top, left: coords.left }}
              className={cn(
                'pointer-events-none fixed z-50 whitespace-nowrap rounded-item bg-surface-inverse px-2.5 py-1.5 text-ui-xs font-normal text-surface shadow-lg',
                className
              )}
            >
              {label}
            </div>,
            document.body
          )
        : null}
    </span>
  );
}
