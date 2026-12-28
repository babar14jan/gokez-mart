import { useState } from 'react';
import { Clock } from 'lucide-react';
import CategoryGridIcon from './CategoryGridIcon';
import { GOKEZ_GREEN } from '../constants/brand';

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
  const [onDemandImgFailed, setOnDemandImgFailed] = useState(false);

  const tabs = [
    { id: 'home', label: 'Home', selected: active === 'home', onSelect: () => onChange('home') },
    { id: 'categories', label: 'Categories', selected: active === 'categories', onSelect: () => onChange('categories') },
    { id: 'fresh', label: 'Fresh', selected: freshActive, onSelect: onFreshness },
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
            className={`flex-1 flex flex-col items-center relative ${isDemand && !onDemandImgFailed ? 'justify-center' : 'justify-end gap-0.5 pb-1'} ${
              tab.selected
                ? (isDemand ? 'text-purple-700 dark:text-purple-300' : 'text-[#087A43] dark:text-[#34B86A]')
                : (isDemand ? 'text-purple-500 dark:text-purple-400' : 'text-gray-500 dark:text-slate-400')
            }`}
          >
            {tab.selected && <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full" style={{ backgroundColor: isDemand ? '#7c3aed' : GOKEZ_GREEN }} />}
            {tab.id === 'categories' ? (
              <CategoryGridIcon className="h-6 w-6" filled={tab.selected} />
            ) : isDemand ? (
              onDemandImgFailed ? (
                <Clock className="h-7 w-7" strokeWidth={tab.selected ? 2.4 : 2} />
              ) : (
                <img src="/on_demand.webp" alt="On demand" width={44} height={44} decoding="async" onError={() => setOnDemandImgFailed(true)} className={`h-11 w-11 object-contain ${tab.selected ? 'opacity-100' : 'opacity-90 dark:opacity-95'}`} />
              )
            ) : tab.id === 'home' ? (
              <span className="relative inline-flex h-7 w-7 isolate">
                <img src="/gokez_mart_logo.webp" alt="" width={28} height={28} decoding="async" className={`h-7 w-7 object-contain ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
                {tab.selected && <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-yellow-400" style={{ WebkitMaskImage: 'url(/gokez_mart_logo.webp)', maskImage: 'url(/gokez_mart_logo.webp)', WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center', mixBlendMode: 'darken' }} />}
              </span>
            ) : (
              <img src="/Daily.webp" alt="" width={24} height={24} decoding="async" className={`h-6 w-6 object-contain ${tab.selected ? 'opacity-100' : inactiveImageClass}`} />
            )}
            {!(isDemand && !onDemandImgFailed) && (
              <span className={`whitespace-nowrap text-[12px] font-semibold ${tab.selected ? (isDemand ? 'font-bold text-purple-700 dark:text-purple-300' : 'font-bold text-[#087A43] dark:text-[#34B86A]') : ''}`}>
                {tab.label}
              </span>
            )}
          </button>
        )})}
      </div>
    </nav>
  );
}
