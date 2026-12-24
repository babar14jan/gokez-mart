import type { ReactNode } from 'react';

interface SectionHeadingProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  align?: 'left' | 'center';
}

export default function SectionHeading({ title, subtitle, action, className = '', align = 'left' }: SectionHeadingProps) {
  const centered = align === 'center';
  return (
    <div className={`relative mb-3 flex items-end gap-3 ${centered ? 'justify-center text-center' : 'justify-between'} ${className}`}>
      <div className={centered ? 'min-w-0 flex-1' : 'min-w-0'}>
        <h2 className="text-balance text-[17px] font-bold tracking-tight text-[var(--shelf-title,#1a1a1a)] dark:text-white">{title}</h2>
        {subtitle && <p className="mt-0.5 text-micro text-[var(--shelf-subtitle,#6b7280)] dark:text-slate-400">{subtitle}</p>}
      </div>
      {!centered && action}
      {centered && action ? <div className="absolute right-0 top-0">{action}</div> : null}
    </div>
  );
}
