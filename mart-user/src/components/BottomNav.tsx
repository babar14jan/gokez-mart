import { useCallback, useState } from 'react';
import { Sprout, Zap } from 'lucide-react';
import CategoryGridIcon from './CategoryGridIcon';
import { IconWithFallback } from './SmartImage';

type NavView = 'home' | 'categories' | 'on_demand';

interface BottomNavProps {
  active: NavView | 'fresh' | 'account';
  onChange: (v: NavView | 'account') => void;
  onFreshness: () => void;
  freshActive?: boolean;
  hidden?: boolean;
  inFlow?: boolean;
  onDemandEnabled?: boolean;
}

export default function BottomNav({ active, onChange, onFreshness, freshActive = false, hidden = false, inFlow = false, onDemandEnabled = false }: BottomNavProps) {
  const inactiveImageClass = 'opacity-90 dark:opacity-95';
  const [onDemandImgLoaded, setOnDemandImgLoaded] = useState(false);
  const handleOnDemandStatus = useCallback((status: 'loaded' | 'fallback') => setOnDemandImgLoaded(status === 'loaded'), []);

  const tabs = [
    { id: 'home', label: 'Home', selected: active === 'home', onSelect: () => onChange('home') },
    { id: 'categories', label: 'Categories', selected: active === 'categories', onSelect: () => onChange('categories') },
    { id: 'fresh', label: 'Daily Fresh', selected: freshActive, onSelect: onFreshness },
    { id: 'on_demand', label: 'On demand', selected: active === 'on_demand', onSelect: () => onChange('on_demand') },
  ] as const;

  return (
    <nav
      aria-hidden={hidden || undefined}
      className={`mobile-bottom-nav${hidden ? ' nav-hidden' : ''} sm:hidden ${inFlow ? 'relative' : 'fixed bottom-0 left-0 right-0'} z-40 bg-white dark:bg-slate-900 border-t border-gray-200 dark:border-slate-700`}
    >
      <div className="flex items-stretch h-[3.25rem] max-w-lg mx-auto">
        {tabs.filter(tab => tab.id !== 'on_demand' || onDemandEnabled).map(tab => {
          const isDemand = tab.id === 'on_demand';
          return (
          <button
            key={tab.id}
            type="button"
            onClick={tab.onSelect}
            aria-current={tab.selected ? 'page' : undefined}
            className={`flex-1 flex flex-col items-center relative ${isDemand && onDemandImgLoaded ? 'justify-center' : 'justify-end gap-0.5 pb-1'} ${
              tab.selected
                ? (isDemand ? 'text-purple-700 dark:text-purple-300' : 'text-[#087A43] dark:text-[#34B86A]')
                : (isDemand ? 'text-purple-500 dark:text-purple-400' : 'text-[#9ca3af] dark:text-[#9ca3af]')
            }`}
          >
            {tab.id === 'categories' ? (
              <span className="mt-1 flex h-[26px] w-[26px] items-center justify-center">
                <CategoryGridIcon className="h-6 w-6" filled={tab.selected} />
              </span>
            ) : isDemand ? (
              <IconWithFallback
                src="/on_demand.webp"
                alt="On demand"
                width={44}
                height={44}
                fallback={<Zap className="h-7 w-7" strokeWidth={tab.selected ? 2.4 : 2} />}
                className={`h-11 w-11 ${tab.selected ? 'opacity-100' : 'opacity-90 dark:opacity-95'}`}
                onStatusChange={handleOnDemandStatus}
              />
            ) : tab.id === 'home' ? (
              <img src={tab.selected ? '/gokez_mart_logo.webp' : '/gokez_mart_logo_inactive.webp'} alt="" width={28} height={28} decoding="async" className={`h-7 w-7 object-contain ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
            ) : (
              <span className={`mt-1 flex h-[26px] w-[26px] items-center justify-center rounded-lg border-2 ${tab.selected ? 'border-[#087A43] dark:border-[#34B86A]' : 'border-[#9ca3af] dark:border-[#9ca3af]'}`}>
                <IconWithFallback
                  src="/Daily.webp"
                  width={22} height={22}
                  fallback={<Sprout className="h-[18px] w-[18px]" />}
                  className={`h-[22px] w-[22px] ${tab.selected ? 'opacity-100' : inactiveImageClass}`}
                />
              </span>
            )}
            {!(isDemand && onDemandImgLoaded) && (
              <span className={`whitespace-nowrap text-[12px] font-semibold ${tab.selected ? (isDemand ? 'font-bold text-purple-700 dark:text-purple-300' : 'font-bold text-[#087A43] dark:text-[#34B86A]') : 'text-black dark:text-white'}`}>
                {tab.label}
              </span>
            )}
          </button>
        )})}
      </div>
    </nav>
  );
}
