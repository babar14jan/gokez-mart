import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Category, HomeSection, Product } from '../services/api';
import ProductCard, { getDiscountedPrice } from './ProductCard';
import Button from './ui/Button';
import SectionHeading from './ui/SectionHeading';
import ReferralBanner from './ReferralBanner';
import { useCustomerAuthStore } from '../store/customerAuthStore';
import ThemedShelfContainer from './ThemedShelfContainer';

function getKind(section: HomeSection) {
  return section.kind || section.sectionKey || 'manual';
}

function isOnDemandProduct(product: any): boolean {
  if (product?.isOnDemand === true || product?.is_on_demand === true) return true;
  return /on[-_\s]?demand/i.test(`${product?.categorySlug || ''} ${product?.categoryName || ''}`);
}

export function resolveSectionItems(
  section: HomeSection,
  products: Product[],
  categories: Category[],
): Product[] {
  if (section.kind === 'referral_banner' || section.kind === 'promo_banner' || section.kind === 'category_tiles') return [{ id: section.id } as Product];
  if (section.kind === 'on_demand') return [];

  if (Array.isArray((section as any).items) && (section as any).items.length) {
    const byId = new Map(products.map(p => [p.id, p]));
    const merged: Product[] = [];
    for (const it of (section as any).items) {
      const m = byId.get(it.id) || it;
      if (m && !isOnDemandProduct(m)) merged.push(m as Product);
    }
    return merged;
  }

  const cfg: any = section.config || {};
  const kind = (section as any).kind || (section as any).sectionKey || 'manual';
  // Fresh is a nav page config, never a home shelf.
  if (kind === 'fresh') return [];
  const slugs: string[] = Array.isArray(cfg.categorySlugs) && cfg.categorySlugs.length ? cfg.categorySlugs : (cfg.categorySlug ? [cfg.categorySlug] : []);
  // Config slugs are stored lowercase; compare case-insensitively so a legacy
  // category like "Fruits" still matches "fruits".
  const wantedSlugs = new Set(slugs.map(slug => String(slug).toLowerCase()));
  let list: Product[] = products as Product[];

  if (kind === 'top_picks' || kind === 'manual' || kind === 'new_arrivals') {
    const byId = new Map((products as Product[]).map(p => [p.id, p]));
    list = ((cfg.productIds || []) as string[]).map(id => byId.get(id)).filter((p): p is Product => Boolean(p));
    if (slugs.length && kind !== 'new_arrivals') {
      const cats = new Set((categories as Category[]).filter(c => wantedSlugs.has(String((c as any).slug || '').toLowerCase())).map(c => (c as any).id));
      if (!cats.size) return [];
      list = list.filter(p => (p as any).categoryId && cats.has((p as any).categoryId));
    }
  } else {
    if (slugs.length) {
      const cats = new Set((categories as Category[]).filter(c => wantedSlugs.has(String((c as any).slug || '').toLowerCase())).map(c => (c as any).id));
      if (!cats.size) return [];
      list = list.filter(p => (p as any).categoryId && cats.has((p as any).categoryId));
    }
    if (kind === 'combo' || kind === 'todays_combos') {
      list = list.filter(p => (p as any).isBundle);
    } else if (kind === 'fresh_vegetables') {
      list = list.filter(p => !(p as any).isBundle);
    } else if (kind === 'deals') {
      list = list
        .filter(p => ((p as any).discountPercent || 0) > 0)
        .sort((a, b) => ((b as any).discountPercent || 0) - ((a as any).discountPercent || 0));
    } else if (kind === 'below_30') {
      const maxPrice = typeof cfg.maxPrice === 'number' && cfg.maxPrice > 0 ? cfg.maxPrice : 30;
      list = list
        .filter(p => (p as any).availabilityStatus === 'available' && (p as any).isAvailable !== false && getDiscountedPrice(p) < maxPrice)
        .sort((a, b) => getDiscountedPrice(a) - getDiscountedPrice(b));
    } else if (kind === 'category') {
      if ((cfg.productIds || []).length) {
        const byId = new Map(list.map(p => [(p as any).id, p]));
        const picked: Product[] = ((cfg.productIds) as string[]).map(id => byId.get(id)).filter((p): p is Product => Boolean(p));
        const rest = list.filter((p: any) => !((cfg.productIds) as string[]).includes(p.id));
        list = [...picked, ...rest];
      }
      if (cfg.sort === 'price_asc') list = [...list].sort((a,b) => ((a as any).price||0)-((b as any).price||0));
      else if (cfg.sort === 'price_desc') list = [...list].sort((a,b) => ((b as any).price||0)-((a as any).price||0));
    }
  }

  list = list.filter(p => !isOnDemandProduct(p));
  const limit = typeof cfg.limit === 'number' && cfg.limit > 0 ? cfg.limit : null;
  if (kind === 'combo' || kind === 'todays_combos') return list as Product[];
  return (limit ? list.slice(0, limit) : list) as Product[];
}


function sectionLayout(section: HomeSection): 'row' | 'grid' | 'hero' | 'tiles' {
  const l = section.layout || section.config?.layout;
  if (l === 'row' || l === 'grid' || l === 'hero' || l === 'tiles') return l;
  const kind = getKind(section);
  if (kind === 'combo' || kind === 'todays_combos' || kind === 'top_picks' || kind === 'manual' || kind === 'bestsellers' || kind === 'new_arrivals') return 'row';
  if (kind === 'banner') return 'hero';
  if (kind === 'category_tiles') return 'tiles';
  return kind === 'fresh_vegetables' || kind === 'category' ? 'grid' : 'row';
}

function gridCols(section: HomeSection): string {
  const kind = getKind(section);
  if (kind === 'combo' || kind === 'todays_combos' || kind === 'top_picks') return 'grid-cols-2';
  if (section.config?.columns === 4) return 'grid-cols-4';
  if (section.config?.columns === 3) return 'grid-cols-3';
  return 'grid-cols-3 sm:grid-cols-5 md:grid-cols-6';
}

// Slightly wider than the catalogue grid so the next card remains visible as a
// natural cue that this row continues horizontally.
const homeRowCardWidth = 'w-[calc((100%-1.25rem)/2.85)] min-w-[calc((100%-1.25rem)/2.85)]';

export interface ResolvedSection {
  section: HomeSection;
  items: Product[];
}

interface HomeSectionsProps {
  entries: ResolvedSection[];
  categories: Category[];
  products: Product[];
  onViewAll: (section: HomeSection, items: Product[]) => void;
  onSelectCategory: (slug: string) => void;
}

export function resolveOnDemandBannerHref(section: HomeSection): string | null {
  const cfg = section.config || {};
  if (cfg.productId) return `/on-demand?product=${cfg.productId}`;
  return cfg.href || null;
}

function normalizeOnDemandBanner(section: HomeSection, products: Product[]): HomeSection {
  const cfg: any = section.config || {};
  const product = cfg.productId ? products.find(p => p.id === cfg.productId) : undefined;
  return {
    ...section,
    config: {
      ...cfg,
      imageUrl: cfg.imageUrl || product?.photoUrl || null,
      href: resolveOnDemandBannerHref(section) || cfg.href || null,
      buttonText: cfg.buttonText || cfg.cta || 'Shop now',
    },
  };
}

export function BannerSlider({ count, children, autoPlayMs = 0 }: { count: number; children: React.ReactNode; autoPlayMs?: number }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const step = () => {
    const first = trackRef.current?.firstElementChild as HTMLElement | undefined;
    return first ? first.offsetWidth + 12 : 0;
  };
  const goTo = (index: number) => {
    const el = trackRef.current;
    const s = step();
    if (!el || s <= 0 || count < 1) return;
    const next = ((index % count) + count) % count;
    el.scrollTo({ left: next * s, behavior: 'smooth' });
    setActive(next);
  };
  useEffect(() => {
    if (!autoPlayMs || count < 2 || paused) return;
    const s = step();
    if (s <= 0) return;
    const next = (active + 1) % count;
    const timer = window.setTimeout(() => goTo(next), autoPlayMs);
    return () => window.clearTimeout(timer);
  }, [active, autoPlayMs, count, paused]);
  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        ref={trackRef}
        onScroll={() => {
          const el = trackRef.current;
          const s = step();
          if (el && s > 0) setActive(Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / s))));
        }}
        className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 scrollbar-hide snap-x snap-mandatory"
      >
        {children}
      </div>
      {count > 1 && (
        <div className="mt-2 flex items-center justify-center gap-1.5">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to banner ${i + 1}`}
              aria-current={active === i ? 'true' : undefined}
              onClick={() => goTo(i)}
              className={`h-1.5 rounded-full transition-all ${active === i ? 'w-4 bg-gokez-700 dark:bg-gokez-400' : 'w-1.5 bg-gokez-200 dark:bg-slate-600'}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function openBannerHref(href: string, onSelectCategory: (slug: string) => void) {
  if (href.startsWith('#')) {
    window.location.hash = href;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  if (href.startsWith('/category/')) {
    const slug = href.split('/category/')[1]?.split('?')[0];
    if (slug) onSelectCategory(slug);
    return;
  }
  if (href.startsWith('/')) {
    window.history.pushState({}, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
    return;
  }
  if (/^(https?:|mailto:|tel:)/i.test(href)) window.location.assign(href);
}

export default function HomeSections({ entries, categories, products, onViewAll, onSelectCategory }: HomeSectionsProps) {
  // Group consecutive promo/referral banner cards into one slideshow (separate from top carousel).
  // All on-demand banners are gathered into a single slider at the first one's position.
  const groups: Array<{ kind: 'section'; entry: ResolvedSection } | { kind: 'promo_row'; entries: ResolvedSection[]; onDemand?: boolean }> = [];
  for (const entry of entries) {
    const k = getKind(entry.section);
    if (k === 'referral_banner' || k === 'promo_banner') {
      const last = groups[groups.length - 1];
      if (last?.kind === 'promo_row' && !last.onDemand) last.entries.push(entry);
      else groups.push({ kind: 'promo_row', entries: [entry] });
    } else if (k === 'on_demand') {
      const existing = groups.find(g => g.kind === 'promo_row' && g.onDemand);
      if (existing && existing.kind === 'promo_row') existing.entries.push(entry);
      else groups.push({ kind: 'promo_row', onDemand: true, entries: [entry] });
    } else {
      groups.push({ kind: 'section', entry });
    }
  }

  const isLoggedIn = useCustomerAuthStore(s => s.isLoggedIn);
  return (
    <div className="space-y-8">
      {groups.map((group) => {
        if (group.kind === 'promo_row') {
          const visible = group.entries.filter(({ section }) => {
            const rule = section.visibilityRule || 'always';
            if (rule === 'guests' && isLoggedIn) return false;
            if (rule === 'logged_in' && !isLoggedIn) return false;
            return true;
          });
          if (visible.length === 0) return null;
          if (group.onDemand) {
            const banners = visible.map(({ section }) => normalizeOnDemandBanner(section, products));
            const showViewAll = group.entries.some(({ section }) => (section.config as any)?.viewAllStyle !== 'none');
            const heading = showViewAll ? (
              <SectionHeading
                title="On demand"
                className="mb-3"
                action={
                  <Button variant="secondary" size="xs" className="!rounded-md translate-y-[3px]" onClick={() => openBannerHref('/on-demand', onSelectCategory)}>
                    View all
                  </Button>
                }
              />
            ) : null;
            return (
              <section key={`on-demand-banners-${visible.map(v => v.section.id).join('-')}`}>
                {heading}
                {banners.length === 1 ? (
                  <ReferralBanner section={banners[0]} products={products} />
                ) : (
                  <BannerSlider count={banners.length} autoPlayMs={4500}>
                    {banners.map(banner => (
                      <div key={banner.id} className="w-[88%] min-w-[88%] snap-start sm:w-[70%] sm:min-w-[70%]">
                        <ReferralBanner section={banner} products={products} />
                      </div>
                    ))}
                  </BannerSlider>
                )}
              </section>
            );
          }
          if (visible.length === 1) {
            return <ReferralBanner key={visible[0].section.id} section={visible[0].section} products={products} />;
          }
          return (
            <section key={`promo-row-${visible.map(v => v.section.id).join('-')}`}>
              <BannerSlider count={visible.length} autoPlayMs={4500}>
                {visible.map(({ section }) => (
                  <div key={section.id} className="w-[88%] min-w-[88%] snap-start sm:w-[70%] sm:min-w-[70%]">
                    <ReferralBanner section={section} products={products} />
                  </div>
                ))}
              </BannerSlider>
            </section>
          );
        }
        const { section, items } = group.entry;
        const kind = getKind(section);
        const layout = sectionLayout(section);
        const isBanner = kind === 'banner' || layout === 'hero';
        const isTiles = kind === 'category_tiles' || layout === 'tiles';
        const visibleItems = items;

        if (kind === 'referral_banner') {
          return <ReferralBanner key={section.id} section={section} products={products} />;
        }

        const viewAllLabel = section.badge || 'View all';

        const promoProduct = section.config?.productId
          ? products.find(product => product.id === section.config.productId)
          : undefined;
        const bannerImage = section.config?.imageUrl || promoProduct?.photoUrl || null;
        if (isBanner && (bannerImage || promoProduct)) {
          const href = kind === 'on_demand'
            ? resolveOnDemandBannerHref(section)
            : (section.config?.href || (promoProduct ? `/product/${promoProduct.id}` : null));
          const btnText = section.config?.buttonText || section.config?.cta || (promoProduct ? 'View details' : (section.badge || (href ? 'Shop now' : null)));
          const el = (
            <div className="relative w-full rounded-2xl overflow-hidden">
              {bannerImage
                ? <img src={bannerImage} alt={section.config?.alt || promoProduct?.name || section.title} loading="lazy" className="w-full h-44 sm:h-56 object-cover" />
                : <div className="h-44 w-full bg-gradient-to-r from-gokez-700 to-gokez-500 sm:h-56" />}
              {(section.title || section.subtitle || btnText) && (
                <div className="absolute inset-0 flex flex-col justify-end p-4 bg-gradient-to-t from-black/60 to-transparent">
                  {section.title && <p className="text-base font-bold text-white">{section.title}</p>}
                  {section.subtitle && <p className="text-xs text-white/90 mt-0.5">{section.subtitle}</p>}
                  {btnText && href && (
                    <button type="button" onClick={(e:any)=>{ e.preventDefault(); e.stopPropagation(); openBannerHref(href, onSelectCategory); }} className="mt-2 self-start inline-flex items-center rounded-full border border-white/60 bg-white px-3.5 py-2 text-xs font-bold text-gokez-800 shadow-sm transition-colors hover:bg-cream-50">{btnText}</button>
                  )}
                  {btnText && !href && (
                    <span className="mt-2 self-start inline-flex items-center px-3 py-1.5 rounded-lg bg-white/90 text-gray-900 text-xs font-semibold border border-white/60 shadow-sm">{btnText}</span>
                  )}
                </div>
              )}
            </div>
          );
          const onClick = (e: any) => {
            if (!href) return;
            e.preventDefault();
            e.stopPropagation();
            openBannerHref(href, onSelectCategory);
          };
          const onKeyDown = (e: any) => {
            if (!href || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
            openBannerHref(href, onSelectCategory);
          };
          return (
            <section key={section.id}>
              {href ? <div onClick={onClick} onKeyDown={onKeyDown} role="button" tabIndex={0} className="block cursor-pointer">{el}</div> : el}
            </section>
          );
        }

        const rawViewAllStyle = (section.config as any)?.viewAllStyle;
        const viewAllStyle = rawViewAllStyle === 'bar' || rawViewAllStyle === 'none' ? rawViewAllStyle : (isTiles ? 'none' : 'button');
        const titleAlign = (section.config as any)?.titleAlign === 'center' ? 'center' : 'left';
        const showTopViewAll = viewAllStyle === 'button' && titleAlign !== 'center';
        const showBottomViewAll = (viewAllStyle === 'bar' || (viewAllStyle === 'button' && titleAlign === 'center')) && visibleItems.length > 0;
        const content = (
          <>
            <SectionHeading
              title={String(section.title || '')}
              subtitle={section.subtitle ? String(section.subtitle) : undefined}
              align={titleAlign}
              className="mb-4"
              action={showTopViewAll ? (
                <Button variant="secondary" size="xs" className="!rounded-md translate-y-[3px]" onClick={() => onViewAll(section, items)}>
                  {viewAllLabel}
                </Button>
              ) : undefined}
            />

            <div className="mt-6">
            {isTiles ? (
              (() => {
                const activeProducts = products.filter(p => p.availabilityStatus !== 'hidden');
                const byId = new Map(activeProducts.map(p => [p.id, p]));
                const tileMap: any = (section.config as any)?.categoryTileProducts || {};
                const configuredSlugs: string[] = section.config?.categorySlugs || [];
                const categoryOrder = new Map(categories.map((c: any, i: number) => [String(c.slug).toLowerCase(), i]));
                const tiles = [...(configuredSlugs.length ? configuredSlugs : categories.map(c => c.slug))]
                  .sort((a: string, b: string) => (categoryOrder.get(String(a).toLowerCase()) ?? Infinity) - (categoryOrder.get(String(b).toLowerCase()) ?? Infinity))
                  .map((slug: string) => {
                    const cat = categories.find(c => String(c.slug).toLowerCase() === String(slug).toLowerCase());
                    if (!cat) return null;
                    const pickedIds: string[] = tileMap[String(cat.slug).toLowerCase()] || tileMap[cat.id] || [];
                    const picked = (pickedIds.length
                      ? pickedIds.map(id => byId.get(id))
                      : activeProducts.filter(p => p.categoryId === cat.id)).filter(Boolean).slice(0, 4);
                    return picked.length ? { cat, picked } : null;
                  })
                  .filter(Boolean)
                  .slice(0, configuredSlugs.length ? undefined : (typeof section.config?.limit === 'number' && section.config.limit > 0 ? section.config.limit : 8));
                return (
                  <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
                    {tiles.map((tile: any) => {
                      const slots = Array.from({ length: 4 }, (_, i) => tile.picked[i]?.photoUrl || null);
                      return (
                        <button
                          key={tile.cat.slug}
                          type="button"
                          onClick={() => onSelectCategory(tile.cat.slug)}
                          className="group relative flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-[22px] bg-gradient-to-b from-white to-slate-50 p-2 text-center shadow-[0_6px_0_#E2E8F0,0_12px_20px_rgba(15,23,42,0.12)] ring-1 ring-black/5 transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_8px_0_#E2E8F0,0_16px_24px_rgba(15,23,42,0.16)] active:translate-y-1 active:shadow-[0_2px_0_#E2E8F0,0_4px_8px_rgba(15,23,42,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gokez-400"
                        >
                          <span aria-hidden="true" className="pointer-events-none absolute inset-x-2 top-1 h-1 rounded-full bg-white/80 blur-[1px]" />
                          <span className="grid aspect-square w-full grid-cols-2 grid-rows-2 gap-1">
                            {slots.map((url, i) => (
                              <span key={i} className="relative overflow-hidden rounded-xl bg-white shadow-[0_2px_0_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] ring-1 ring-black/5">
                                {url ? (
                                  <img key={i} src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
                                ) : (
                                  <span className="flex h-full w-full items-center justify-center bg-slate-50 text-xl" aria-hidden="true">{i === 0 ? (tile.cat.icon || '🛒') : ''}</span>
                                )}
                                <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-white/20 to-transparent" />
                              </span>
                            ))}
                          </span>
                          <span className="w-full break-words px-1 text-[11px] font-bold leading-tight text-slate-900">{tile.cat.name}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()
            ) : layout === 'row' ? (
              <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 scrollbar-hide md:mx-0 md:grid md:grid-cols-6 md:gap-2.5 md:overflow-visible md:px-0 md:pb-0">
                {visibleItems.map((p: any) => (
                  <div key={p.id} className={`${homeRowCardWidth} flex-shrink-0 md:w-auto md:min-w-0 md:shrink`}>
                    <ProductCard product={p} />
                  </div>
                ))}
                {showTopViewAll && visibleItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onViewAll(section, items)}
                    className={`${homeRowCardWidth} group flex flex-shrink-0 flex-col overflow-hidden rounded-xl border border-cream-200 bg-white text-left shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lift active:scale-[0.98] md:w-auto md:min-w-0 md:shrink dark:border-slate-700 dark:bg-slate-800`}
                  >
                    <span className="flex aspect-square w-full items-center justify-center bg-gradient-to-br from-gokez-50 to-cream-100 dark:from-slate-700 dark:to-slate-800">
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-gokez-700 shadow-sm transition-transform group-hover:translate-x-0.5 dark:bg-slate-900 dark:text-gokez-300">
                        <ArrowRight className="h-5 w-5" aria-hidden="true" />
                      </span>
                    </span>
                    <span className="flex flex-1 flex-col px-2 pb-2.5 pt-1.5">
                      <span className="text-[13px] font-semibold leading-[1.3] text-ink dark:text-white">{viewAllLabel}</span>
                      <span className="mt-auto pt-1.5 text-[11px] font-medium leading-none text-gray-500 dark:text-slate-400">See all products</span>
                    </span>
                  </button>
                )}
              </div>
            ) : layout === 'grid' ? (
              <div className={`grid ${gridCols(section)} gap-2.5`}>
                {(section.config?.limit ? visibleItems : visibleItems.slice(0, 6)).map((p: any) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            ) : layout === 'hero' ? (
              <div className="space-y-2.5">
                {visibleItems.slice(0, 2).map((p: any) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            ) : (
              <div className={`grid ${gridCols(section)} gap-2.5`}>
                {visibleItems.slice(0, 6).map((p: any) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            )}
            {showBottomViewAll && (
              <button
                type="button"
                onClick={() => onViewAll(section, items)}
                className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-gokez-200 bg-white px-4 text-xs font-bold text-gokez-800 shadow-sm transition-colors hover:border-gokez-300 hover:bg-gokez-50 dark:border-gokez-800 dark:bg-slate-800 dark:text-white dark:hover:bg-gokez-900/30"
              >
                {viewAllLabel}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            </div>

          </>
        );
        return (
          <section key={section.id}>
            <ThemedShelfContainer appearance={(section.config as any)?.appearance}>
              {content}
            </ThemedShelfContainer>
          </section>
        );
      })}
    </div>
  );
}
