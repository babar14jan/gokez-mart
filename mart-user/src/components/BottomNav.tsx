import { User } from 'lucide-react';
import CategoryGridIcon from './CategoryGridIcon';

type NavView = 'home' | 'categories' | 'account';

interface BottomNavProps {
  active: NavView | 'fresh';
  onChange: (v: NavView) => void;
  onFreshness: () => void;
  freshActive?: boolean;
}

export default function BottomNav({ active, onChange, onFreshness, freshActive = false }: BottomNavProps) {
  const inactiveImageClass = 'opacity-45 saturate-0 brightness-95 hover:opacity-100 hover:saturate-100 dark:brightness-125';

  const tabs = [
    { id: 'home', label: 'Home', selected: active === 'home', onSelect: () => onChange('home') },
    { id: 'categories', label: 'Categories', selected: active === 'categories', onSelect: () => onChange('categories') },
    { id: 'account', label: 'Account', selected: active === 'account', onSelect: () => onChange('account') },
  ] as const;

  return (
    <nav className="mobile-bottom-nav relative z-40 flex items-center gap-3">
      <div className="grid h-14 min-w-0 flex-1 grid-cols-3 items-stretch rounded-[30px] bg-white px-1.5 shadow-[0_6px_24px_rgba(20,32,26,0.12),0_1px_3px_rgba(20,32,26,0.06)] ring-1 ring-black/[0.04] dark:bg-slate-800 dark:ring-white/10 sm:px-2">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={tab.onSelect}
            aria-current={tab.selected ? 'page' : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-1 transition-colors duration-200 ${
              tab.selected
                ? 'text-gokez-700 dark:text-gokez-300'
                : 'text-gray-500 hover:text-gokez-700 dark:text-slate-400 dark:hover:text-gokez-300'
            }`}
          >
            {tab.id === 'categories' ? (
              <CategoryGridIcon className="h-6 w-6" filled={tab.selected} />
            ) : tab.id === 'account' ? (
              <User className="h-6 w-6" fill="currentColor" strokeWidth={tab.selected ? 2.4 : 2} />
            ) : (
              <img src="/gokez_mart_logo.webp" alt="" width={24} height={24} decoding="async" className={`h-6 w-6 object-contain transition-[filter,opacity] duration-200 ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
            )}
            <span className={`whitespace-nowrap text-[11px] font-semibold leading-none tracking-tight sm:text-xs ${tab.selected ? 'font-bold' : ''}`}>
              {tab.label}
            </span>
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={onFreshness}
        aria-label="Freshness"
        aria-current={freshActive ? 'page' : undefined}
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white shadow-[0_4px_16px_rgba(20,32,26,0.12)] transition-shadow duration-200 dark:bg-slate-800 ${
          freshActive
            ? 'ring-2 ring-gokez-600 dark:ring-gokez-300'
            : 'ring-1 ring-black/[0.04] dark:ring-white/10'
        }`}
      >
        <img src="/fresh_icon.webp" alt="" width={40} height={40} decoding="async" className="h-10 w-10 object-contain" />
      </button>
    </nav>
  );
}
