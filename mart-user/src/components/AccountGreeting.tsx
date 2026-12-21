import { useCustomerAuthStore } from '../store/customerAuthStore';
import { User } from 'lucide-react';

export default function AccountGreeting() {
  const { name, isLoggedIn } = useCustomerAuthStore();
  const firstName = (name || '').trim().split(/\s+/)[0] || 'there';

  return isLoggedIn ? (
    <div className="flex min-w-0 items-center">
      <span className="min-w-0 max-w-[10rem] truncate text-sm font-bold leading-tight text-black dark:text-white">Hi, {firstName}</span>
    </div>
  ) : (
    <div className="flex min-w-0 items-center gap-2">
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-gokez-900/10 bg-white/40 dark:border-slate-600 dark:bg-slate-800">
        <User className="h-3.5 w-3.5 text-black dark:text-slate-200" />
      </span>
      <span className="min-w-0 max-w-[10rem] truncate text-sm font-bold leading-tight text-black dark:text-white">Hi Guest</span>
    </div>
  );
}
