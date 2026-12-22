import { User } from 'lucide-react';
import CategoryGridIcon from './CategoryGridIcon';
import { GOKEZ_GREEN } from '../constants/brand';

type NavView = 'home' | 'categories' | 'account';

interface BottomNavProps {
  active: NavView | 'fresh';
  onChange: (v: NavView) => void;
  onFreshness: () => void;
  freshActive?: boolean;
  hidden?: boolean;
  inFlow?: boolean;
}

export default function BottomNav({ active, onChange, onFreshness, freshActive = false, hidden = false, inFlow = false }: BottomNavProps) {
  const inactiveImageClass = 'opacity-90 dark:opacity-95';

  const tabs = [
    { id: 'home', label: 'Home', selected: active === 'home', onSelect: () => onChange('home') },
    { id: 'categories', label: 'Categories', selected: active === 'categories', onSelect: () => onChange('categories') },
    { id: 'fresh', label: 'Fresh', selected: freshActive, onSelect: onFreshness },
    { id: 'account', label: 'Account', selected: active === 'account', onSelect: () => onChange('account') },
  ] as const;

  return (
    <nav
      aria-hidden={hidden || undefined}
      className={`mobile-bottom-nav${hidden ? ' nav-hidden' : ''} sm:hidden ${inFlow ? 'relative' : 'fixed bottom-0 left-0 right-0'} z-40 bg-white dark:bg-slate-900 border-t border-gray-200 dark:border-slate-700`}
    >
      <div className="flex items-stretch h-[3.25rem] max-w-lg mx-auto">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={tab.onSelect}
            aria-current={tab.selected ? 'page' : undefined}
            className={`flex-1 flex flex-col items-center justify-end gap-0.5 relative pb-1 ${
              tab.selected
                ? 'text-[#087A43] dark:text-[#34B86A]'
                : 'text-gray-500 dark:text-slate-400'
            }`}
          >
            {tab.selected && <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full" style={{ backgroundColor: GOKEZ_GREEN }} />}
            {tab.id === 'categories' ? (
              <CategoryGridIcon className="h-6 w-6" filled={tab.selected} />
            ) : tab.id === 'account' ? (
              <User className="h-6 w-6" fill="currentColor" strokeWidth={tab.selected ? 2.4 : 2} />
            ) : tab.id === 'home' ? (
              <img src="/gokez_mart_logo.webp" alt="" width={24} height={24} decoding="async" className={`h-6 w-6 object-contain ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
            ) : (
              <img src="/Daily.webp" alt="" width={24} height={24} decoding="async" className={`h-6 w-6 object-contain ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
            )}
            <span className={`whitespace-nowrap text-[12px] font-semibold ${tab.selected ? 'font-bold' : ''}`} style={tab.selected ? { color: GOKEZ_GREEN } : undefined}>
              {tab.label}
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}
