import { Compass, User } from 'lucide-react';
import CategoryGridIcon from './CategoryGridIcon';

type NavView = 'home' | 'categories' | 'explore' | 'account';

interface BottomNavProps {
  /**
   * The active view. 'fresh' is accepted so the Freshness button highlights
   * without lighting another tab.
   */
  active: NavView | 'fresh';
  onChange: (v: NavView) => void;
  onOpenSearch: () => void;
  freshActive?: boolean;
}

export default function BottomNav({ active, onChange, onOpenSearch, freshActive = false }: BottomNavProps) {
  const inactiveImageClass = 'grayscale contrast-125 brightness-75 dark:contrast-100 dark:brightness-125';

  const tabButton = (id: 'home' | 'categories' | 'explore' | 'account', label: string, isActive: boolean) => (
    <button
      onClick={() => onChange(id)}
      className={`relative flex flex-none flex-col items-center justify-center gap-0.5 px-1 transition-colors duration-200 ${
        isActive ? 'text-gokez-700 dark:text-gokez-300' : 'text-gray-700 hover:text-gokez-700 dark:text-slate-300 dark:hover:text-gokez-300'
      }`}
    >
      {id === 'categories' ? (
        <CategoryGridIcon className="h-6 w-6" filled={isActive} />
      ) : id === 'explore' ? (
        <Compass className="h-6 w-6" strokeWidth={isActive ? 2.4 : 2} />
      ) : id === 'account' ? (
        <User className="h-6 w-6" fill="currentColor" strokeWidth={isActive ? 2.4 : 2} />
      ) : (
        <img src="/gokez_mart_logo.webp" alt="" width={24} height={24} decoding="async" className={`h-6 w-6 object-contain transition-[filter,opacity] duration-200 ${isActive ? 'opacity-100' : inactiveImageClass}`} />
      )}
      <span className={`whitespace-nowrap text-[12px] font-semibold ${isActive ? 'font-bold' : ''}`}>
        {label}
      </span>
    </button>
  );

  return (
    <nav className="mobile-bottom-nav relative z-40 border-t border-gray-200 bg-[#f7f8fa] dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto flex h-16 max-w-lg items-center justify-between px-4 pb-2">
        {tabButton('home', 'Home', active === 'home')}
        {tabButton('categories', 'Categories', active === 'categories')}
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Freshness"
          className={`relative flex flex-none flex-col items-center justify-center gap-0.5 px-1 transition-colors duration-200 ${
            freshActive ? 'text-gokez-700 dark:text-gokez-300' : 'text-gray-700 hover:text-gokez-700 dark:text-slate-300 dark:hover:text-gokez-300'
          }`}
        >
          <img
            src="/Daily.webp"
            alt=""
            className={`h-7 w-7 object-contain transition-[filter,opacity] duration-200 ${freshActive ? 'opacity-100' : inactiveImageClass}`}
          />
          <span className={`whitespace-nowrap text-[12px] font-semibold ${freshActive ? 'font-bold' : ''}`}>Freshness</span>
        </button>
        {tabButton('explore', 'Explore', active === 'explore')}
        {tabButton('account', 'Account', active === 'account')}
      </div>
    </nav>
  );
}
