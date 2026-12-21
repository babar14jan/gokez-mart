import { CalendarClock, ChevronRight, Compass, Gift, Info, MapPin, MessageCircle, Package, ShieldCheck, Sparkles, Tag, Truck } from 'lucide-react';
import type { Product } from '../services/api';
import BuyAgain from '../components/BuyAgain';
import ProductCard from '../components/ProductCard';
import SectionHeading from '../components/ui/SectionHeading';
import { buildWhatsAppLink } from '../utils/whatsapp';

interface ExplorePageProps {
  products: Product[];
  supportPhone?: string | null;
  whatsappNumber?: string | null;
  isLoggedIn: boolean;
}

function navigate(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function supportHref(supportPhone?: string | null, whatsappNumber?: string | null): string | null {
  if (whatsappNumber) return buildWhatsAppLink(whatsappNumber, 'Hi, I need help with Gokez Mart.');
  if (supportPhone) return `tel:${supportPhone.replace(/\D/g, '')}`;
  return null;
}

export default function ExplorePage({ products, supportPhone, whatsappNumber, isLoggedIn }: ExplorePageProps) {
  const deals = products
    .filter(p => (p.discountPercent || 0) > 0 && p.availabilityStatus !== 'hidden')
    .sort((a, b) => (b.discountPercent || 0) - (a.discountPercent || 0))
    .slice(0, 4);

  const starters = products
    .filter(p => p.availabilityStatus !== 'hidden')
    .slice()
    .sort((a, b) => (b.discountPercent || 0) - (a.discountPercent || 0) || a.price - b.price)
    .slice(0, 6);

  const helpLink = supportHref(supportPhone, whatsappNumber);

  return (
    <main className="font-sans">
      <div className="mx-auto max-w-6xl space-y-8 px-4 pt-4 sm:px-6">

        <section className="overflow-hidden rounded-[22px] border border-gokez-200 bg-[linear-gradient(135deg,#FFF6BF_0%,#FCEB93_55%,#F7DF74_100%)] p-5 shadow-[0_4px_14px_rgba(191,160,40,0.12)] dark:border-slate-700 dark:bg-[linear-gradient(135deg,#3b330f_0%,#4a3f12_100%)]">
          <div className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-[#5A4100] dark:text-amber-200" aria-hidden="true" />
            <p className="text-lg font-extrabold text-[#172033] dark:text-white">New to Gokez Mart?</p>
          </div>
          <p className="mt-2 max-w-xl text-sm font-medium leading-relaxed text-[#5A4100] dark:text-amber-100/90">
            Your neighbourhood shops, delivered to your door. Here’s how it works.
          </p>
        </section>

        <section aria-label="How it works">
          <p className="mb-3 px-1 text-xs font-bold uppercase tracking-[0.05em] text-gray-500 dark:text-slate-400">How it works</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-cream-200 bg-white p-4 shadow-[0_2px_10px_rgba(23,32,51,0.03)] dark:border-slate-700 dark:bg-slate-800">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gokez-50 text-gokez-700 dark:bg-gokez-900/30 dark:text-gokez-300"><Sparkles className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-bold text-ink dark:text-white">Shop local essentials</p>
              <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-slate-400">Daily groceries and household staples from nearby stores, all in one place.</p>
            </div>
            <div className="rounded-2xl border border-cream-200 bg-white p-4 shadow-[0_2px_10px_rgba(23,32,51,0.03)] dark:border-slate-700 dark:bg-slate-800">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"><Truck className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-bold text-ink dark:text-white">Fast or scheduled delivery</p>
              <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-slate-400">Get it in minutes, or pick a next-day slot that suits you at checkout.</p>
            </div>
            <div className="rounded-2xl border border-cream-200 bg-white p-4 shadow-[0_2px_10px_rgba(23,32,51,0.03)] dark:border-slate-700 dark:bg-slate-800">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300"><ShieldCheck className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-bold text-ink dark:text-white">Track every order</p>
              <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-slate-400">Live order updates and real support whenever you need a hand.</p>
            </div>
          </div>
        </section>

        <section aria-label="Start shopping">
          {isLoggedIn ? (
            <BuyAgain products={products} />
          ) : (
            <>
              <SectionHeading
                title="Popular to get you started"
                subtitle="Easy picks for your first order"
                action={<button type="button" onClick={() => navigate('/categories')} className="shrink-0 text-sm font-semibold text-gokez-700 hover:text-gokez-800 dark:text-gokez-300">See all</button>}
              />
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-6">
                {starters.map(p => <ProductCard key={p.id} product={p} />)}
              </div>
            </>
          )}
          {isLoggedIn && (
            <button type="button" onClick={() => navigate('/categories')} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-gokez-700 hover:text-gokez-800 dark:text-gokez-300">
              Browse all categories <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </section>

        <section aria-label="Save more">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <p className="px-1 text-xs font-bold uppercase tracking-[0.05em] text-gray-500 dark:text-slate-400">Save more</p>
              <p className="mt-1 text-base font-bold text-ink dark:text-white">Deals worth grabbing</p>
            </div>
            <button type="button" onClick={() => navigate('/deals')} className="inline-flex items-center gap-1 text-sm font-semibold text-gokez-700 hover:text-gokez-800 dark:text-gokez-300">
              See all deals <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {deals.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {deals.map(p => <ProductCard key={p.id} product={p} />)}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-cream-300 bg-white px-4 py-6 text-center text-sm text-gray-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              Fresh deals are on the way. Check back soon.
            </div>
          )}

          <button type="button" onClick={() => navigate('/referrals')} className="mt-4 flex w-full items-center gap-3 rounded-2xl border border-gokez-200 bg-gokez-50 px-4 py-4 text-left transition-colors hover:bg-gokez-100 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-white text-gokez-700 shadow-sm dark:bg-slate-700 dark:text-gokez-300"><Gift className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-ink dark:text-white">Refer & earn</span>
              <span className="block text-xs text-gray-600 dark:text-slate-400">Invite friends and earn rewards on their orders.</span>
            </span>
            <ChevronRight className="h-4 w-4 flex-shrink-0 text-gray-400" />
          </button>
        </section>

        <section aria-label="Quick actions">
          <p className="mb-3 px-1 text-xs font-bold uppercase tracking-[0.05em] text-gray-500 dark:text-slate-400">Quick actions</p>
          <div className="overflow-hidden rounded-[18px] border border-cream-200 bg-white shadow-[0_2px_10px_rgba(23,32,51,0.03)] divide-y divide-cream-200 dark:border-slate-700 dark:bg-slate-800 dark:divide-slate-700">
            <button type="button" onClick={() => navigate('/orders')} className="flex min-h-[56px] w-full items-center gap-3 px-4 text-left transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50">
              <Package className="h-4 w-4 text-gokez-700 dark:text-gokez-300" /><span className="flex-1 text-sm font-medium text-ink dark:text-slate-200">Track your orders</span><ChevronRight className="h-4 w-4 text-gray-300" />
            </button>
            <button type="button" onClick={() => navigate('/addresses')} className="flex min-h-[56px] w-full items-center gap-3 px-4 text-left transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50">
              <MapPin className="h-4 w-4 text-gokez-700 dark:text-gokez-300" /><span className="flex-1 text-sm font-medium text-ink dark:text-slate-200">Delivery addresses</span><ChevronRight className="h-4 w-4 text-gray-300" />
            </button>
            <button type="button" onClick={() => navigate('/deals')} className="flex min-h-[56px] w-full items-center gap-3 px-4 text-left transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50">
              <Tag className="h-4 w-4 text-gokez-700 dark:text-gokez-300" /><span className="flex-1 text-sm font-medium text-ink dark:text-slate-200">Today&apos;s deals</span><ChevronRight className="h-4 w-4 text-gray-300" />
            </button>
            {helpLink ? (
              <a href={helpLink} target={helpLink.startsWith('http') ? '_blank' : undefined} rel={helpLink.startsWith('http') ? 'noopener noreferrer' : undefined} className="flex min-h-[56px] w-full items-center gap-3 px-4 text-left transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50">
                <MessageCircle className="h-4 w-4 text-gokez-700 dark:text-gokez-300" /><span className="flex-1 text-sm font-medium text-ink dark:text-slate-200">Help &amp; support</span><ChevronRight className="h-4 w-4 text-gray-300" />
              </a>
            ) : (
              <button type="button" onClick={() => navigate('/about')} className="flex min-h-[56px] w-full items-center gap-3 px-4 text-left transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50">
                <Info className="h-4 w-4 text-gokez-700 dark:text-gokez-300" /><span className="flex-1 text-sm font-medium text-ink dark:text-slate-200">About Gokez Mart</span><ChevronRight className="h-4 w-4 text-gray-300" />
              </button>
            )}
          </div>
        </section>

        <p className="flex items-center justify-center gap-2 pb-2 text-xs text-gray-400 dark:text-slate-500">
          <CalendarClock className="h-3.5 w-3.5" /> Express &amp; scheduled delivery available at checkout
        </p>
      </div>
    </main>
  );
}
