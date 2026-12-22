import type { ReactNode, RefObject, TouchEventHandler } from 'react';

interface AppShellProps {
  className?: string;
  scrollRef?: RefObject<HTMLDivElement>;
  onTouchStart?: TouchEventHandler<HTMLDivElement>;
  onTouchMove?: TouchEventHandler<HTMLDivElement>;
  onTouchEnd?: TouchEventHandler<HTMLDivElement>;
  onTouchCancel?: TouchEventHandler<HTMLDivElement>;
  header?: ReactNode;
  overlay?: ReactNode;
  floatingCart?: ReactNode;
  bottomNav?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

export default function AppShell({
  className = '',
  scrollRef,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  header,
  overlay,
  floatingCart,
  bottomNav,
  children,
  footer,
}: AppShellProps) {
  return (
    <div className={`app-shell dark:bg-slate-900 font-sans ${bottomNav ? 'has-bottom-nav' : ''} ${className}`}>
      {overlay}

      {header}

      <div
        className="app-scroll"
        ref={scrollRef}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
      >
        {children}
        {footer}
      </div>

      {floatingCart}

      {bottomNav}
    </div>
  );
}
