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
  const inactiveImageClass = 'grayscale brightness-95 dark:brightness-125';

  const tabs = [
    { id: 'home', label: 'Home', selected: active === 'home', onSelect: () => onChange('home') },
    { id: 'categories', label: 'Categories', selected: active === 'categories', onSelect: () => onChange('categories') },
    { id: 'fresh', label: 'Freshness', selected: freshActive, onSelect: onFreshness },
    { id: 'account', label: 'Account', selected: active === 'account', onSelect: () => onChange('account') },
  ] as const;

  return (
    <nav className="mobile-bottom-nav relative z-40 border-t border-gray-200 bg-[#f7f8fa] dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto grid h-14 max-w-lg grid-cols-4 items-stretch px-1 sm:px-2">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={tab.onSelect}
            aria-current={tab.selected ? 'page' : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-0 px-0.5 pb-0.5 transition-colors duration-200 ${
              tab.selected
                ? 'text-gokez-700 dark:text-gokez-300'
                : 'text-gray-500 hover:text-gokez-700 dark:text-slate-400 dark:hover:text-gokez-300'
            }`}
          >
            {tab.id === 'categories' ? (
              <CategoryGridIcon className="h-6 w-6" filled={tab.selected} />
            ) : tab.id === 'account' ? (
              <User className="h-6 w-6" fill="currentColor" strokeWidth={tab.selected ? 2.4 : 2} />
            ) : tab.id === 'home' ? (
              <img src="/gokez_mart_logo.webp" alt="" width={24} height={24} decoding="async" className={`h-6 w-6 object-contain transition-[filter,opacity] duration-200 ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
            ) : (
              <img src="/Daily.webp" alt="" width={24} height={24} decoding="async" className={`h-6 w-6 object-contain transition-[filter,opacity] duration-200 ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
            )}
            <span className={`whitespace-nowrap text-[10px] font-semibold leading-none tracking-tight sm:text-[11px] ${tab.selected ? 'font-bold' : ''}`}>
              {tab.label}
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}
