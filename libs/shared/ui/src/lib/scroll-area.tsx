import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export interface ScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  readonly children: ReactNode;
  readonly className?: string;
}

export function ScrollArea({ children, className, ...rest }: ScrollAreaProps) {
  return (
    <div
      className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', className)}
      {...rest}
    >
      {children}
    </div>
  );
}
