import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import WelcomeVisual from '../src/components/WelcomeVisual';
import { isEffectiveAlwaysLightRoute } from '../src/constants/brand';

const render = () => renderToStaticMarkup(createElement(WelcomeVisual));

const readSrc = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const assertWebp = (name: string) => {
  const bytes = readFileSync(new URL(`../public/${name}`, import.meta.url));
  assert.ok(bytes.length > 12, `${name} has no WebP header`);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', `${name} is missing the RIFF header`);
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', `${name} is missing the WEBP header`);
};

describe('welcome visual', () => {
  test('the normal page always shows both supplied images and the fallback copy', () => {
    const html = render();
    assert.match(html, /login-brand-bg/);
    assert.match(html, /<img[^>]+src="\/logo_and_brand_no_slogan\.webp"/);
    assert.ok(existsSync(new URL('../public/logo_and_brand_no_slogan.webp', import.meta.url)));
    assertWebp('logo_and_brand_no_slogan.webp');
    assert.match(html, /login-brand-unit block h-auto max-w-full select-none object-contain/);
    assert.doesNotMatch(html, /welcome-brand-unit/);
    assert.match(html, /<img[^>]+src="\/welcome_image\.webp"/);
    assert.ok(existsSync(new URL('../public/welcome_image.webp', import.meta.url)));
    assertWebp('welcome_image.webp');
    assert.doesNotMatch(html, /get_started\.webp/);
    assert.match(html, /Welcome to Gokez Mart/);
    assert.match(html, /Bringing Your Neighbourhood Shops Online\./);
    assert.match(html, /We’re on a mission to help local shops grow and thrive/);
    assert.match(html, /welcome-fallback-quote[^>]*text-\[16px\][^>]*font-bold[^>]*text-\[#5A4100\]/);
    assert.match(html, /text-\[#087A43\]/);
    assert.match(html, /bg-\[#F4C400\]/);
  });

  test('combined brand art uses the separate logo and wordmark assets', () => {
    const generator = readSrc('../scripts/gen-brand-assets.mjs');
    assert.match(generator, /const LOGO = join\(PUBLIC, 'gokez_mart_logo\.webp'\)/);
    assert.match(generator, /const WORDMARK = join\(PUBLIC, 'gokez_mart_brand_name\.webp'\)/);
    assert.match(generator, /combinedBrand\(join\(PUBLIC, 'logo_and_brand_no_slogan\.webp'\)\)/);
    assert.doesNotMatch(generator, /logo_and_brand\.webp/);
    assert.doesNotMatch(generator, /mart_brand_new\.webp/);
    const html = readSrc('../index.html');
    assert.match(html, /src="\/logo_and_brand_no_slogan\.webp"[^>]*width="722" height="272"/);
    assert.match(html, /width: min\(calc\(210px - 52pt\), 64vw\)/);
    assert.match(html, /splash-brand-lockup \.app-splash-slogan \{[\s\S]*?font-size: clamp\(0\.63rem, 3vw, 0\.72rem\)/);
    assert.match(html, /app-splash-punchline \{[\s\S]*?margin-top: 40px/);
    assert.match(html, /splash-brand-lockup[\s\S]*?app-splash-slogan">Shop Local\. Support Local\.<\/p>/);
    assert.match(html, /transform: translateY\(-10pt\)/);
    assert.match(html, /app-splash-punchline">Bringing Your Neighbourhood<br \/><span class="app-splash-punch-tail">Shops Online<span class="app-splash-loading-dots"/);
    assert.match(html, /@keyframes app-splash-dot-loader/);
  });

  test('missing brand art falls back to text instead of a broken image', () => {
    const visual = readSrc('../src/components/WelcomeVisual.tsx');
    assert.match(visual, /onError=\{\(\) => setLogoFailed\(true\)\}/);
    assert.match(visual, /onError=\{\(\) => setArtFailed\(true\)\}/);
    assert.match(visual, /login-brand-fallback[\s\S]*?Gokez Mart/);
    const account = readSrc('../src/pages/AccountPage.tsx');
    assert.match(account, /onError=\{\(\) => setBrandImgError\(true\)\}/);
    assert.match(account, /login-brand-fallback[\s\S]*?Gokez Mart/);
  });

  test('the welcome content scrolls instead of freezing touch movement', () => {
    const css = readSrc('../src/index.css');
    assert.match(css, /\.welcome-screen \.login-brand-bg \{[\s\S]*?background-image: none/);
    assert.match(css, /\.welcome-screen \.onboarding-scroll \{[\s\S]*?padding-top: clamp\(12px[\s\S]*?-webkit-overflow-scrolling: touch/);
    assert.ok(css.includes('bottom: calc(env(safe-area-inset-bottom, 0px) + clamp(2rem, 3.5vh, 2.5rem))'));
    assert.ok(css.includes('bottom: calc(env(safe-area-inset-bottom, 0px) + 1rem + 12px)'));
    assert.ok(css.includes('padding-left: calc(1rem + env(safe-area-inset-left, 0px))'));
    assert.doesNotMatch(css, /\.welcome-brand-unit/);
    assert.match(css, /\.welcome-image \{[\s\S]*?width: min\(62vw, 220px\)/);
    assert.doesNotMatch(css, /@media \(max-width: 639px\) and \(max-height: 520px\) \{[\s\S]*?\.welcome-image/);
    assert.doesNotMatch(css, /\.welcome-art/);
    const welcomeShell = css.slice(
      css.indexOf('.app-shell.welcome-active .app-scroll'),
      css.indexOf('.welcome-screen {', css.indexOf('.app-shell.welcome-active .app-scroll')),
    );
    assert.doesNotMatch(welcomeShell, /touch-action: none/);
  });

  test('the login page uses one combined brand image instead of three parts', () => {
    const account = readSrc('../src/pages/AccountPage.tsx');
    assert.match(account, /src="\/logo_and_brand_no_slogan\.webp"/);
    assert.doesNotMatch(account, /gokez_mart_logo-header\.png/);
    assert.doesNotMatch(account, /mart_brand_new\.webp/);
    assert.doesNotMatch(account, /login-brand-tagline/);
    assert.match(account, /Your neighbourhood shops,[\s\S]*?now delivering in minutes\s*<span aria-hidden="true">💚<\/span>/);
    assert.match(account, /text-\[#5A4100\] dark:text-\[#F4C400\]/);
    assert.match(account, /login-brand-header relative flex items-start justify-start/);
    const brandHeader = account.slice(account.indexOf('login-brand-header relative'), account.indexOf('login-form-area'));
    assert.doesNotMatch(brandHeader, /-translate-y-/);
    const css = readSrc('../src/index.css');
    assert.match(css, /\.login-brand-unit \{[\s\S]*?top: 15px;[\s\S]*?width: clamp\(64px, 26vw, 88px\)/);
    const punchline = css.slice(css.indexOf('.login-punchline {'), css.indexOf('@media (max-height: 700px)'));
    assert.match(punchline, /max-width: min\(300px, calc\(100vw - 2rem/);
    assert.match(punchline, /white-space: normal/);
    assert.match(punchline, /overflow-wrap: anywhere/);
    assert.doesNotMatch(punchline, /white-space: nowrap/);
    assert.match(css, /@media \(max-width: 360px\) and \(min-height: 521px\)/);
  });

  test('the login page Skip button uses the near-white secondary style', () => {
    const account = readSrc('../src/pages/AccountPage.tsx');
    const skip = account.slice(account.indexOf('onClick={leaveAsGuest}'), account.indexOf('Skip<ChevronRight'));
    assert.match(skip, /bg-white\/95/);
    assert.match(skip, /text-\[#087A43\]/);
    assert.match(skip, /hover:bg-white active:bg-\[#F4FBF5\]/);
    assert.doesNotMatch(skip, /bg-\[#9AEFAF\]/);
  });

  test('the login page uses a single solid background', () => {
    const css = readSrc('../src/index.css');
    assert.doesNotMatch(css, /\.login-page-view\.login-brand-bg::before/);
    assert.ok(css.includes(`.login-page-view.login-brand-bg {
    background-color: #FFD34D;
    background-image: none;
  }`));
    assert.ok(css.includes(`.dark .login-brand-bg,
  .dark .login-page-view.login-brand-bg {
    background-color: #18191a;
    background-image: none;
  }`));
  });

  test('app chrome keeps a neutral nav and onboarding routes stay light', () => {
    const app = readSrc('../src/App.tsx');
    const nav = readSrc('../src/components/BottomNav.tsx');
    const css = readSrc('../src/index.css');
    const themeStore = readSrc('../src/store/themeStore.ts');
    const nativeApp = readSrc('../src/services/nativeApp.ts');
    assert.match(app, /const effectiveDark = isDark && !loginActive && !permissionsActive && !welcomeActive;/);
    assert.match(app, /const themeColor = effectiveDark \? APP_CHROME_DARK : APP_CHROME_LIGHT;/);
    assert.match(nav, /(?:^|[\s"`])bg-white(?:[\s"`]|$)/);
    assert.match(nav, /dark:bg-slate-800(?!\/)/);
    assert.match(css, /--app-nav-bg: #ffffff;/);
    assert.match(css, /\.app-tint-bottom \{[\s\S]*?background-color: var\(--app-nav-bg, #f7f8fa\);/);
    assert.match(css, /\.dark \.app-tint-bottom \{[\s\S]*?background-color: #18191a;/);
    assert.match(css, /\.app-shell\.permissions-active \.app-tint-bottom \{[\s\S]*?background-color: #FFD34D;/);
    assert.match(app, /classList\.toggle\('onboarding-page-open', onboardingActive\)/);
    assert.match(css, /html\.onboarding-page-open body \{[\s\S]*?background-color: #FFD34D;/);
    assert.match(app, /if \(!window\.location\.search\) \{\s*window\.history\.replaceState\(\{\}, '', '\/login'\);/);
    assert.match(themeStore, /if \(isEffectiveAlwaysLightRoute\(\)\)/);
    assert.match(nativeApp, /!isEffectiveAlwaysLightRoute\(\) && document\.documentElement\.classList\.contains\('dark'\)/);
    const html = readSrc('../index.html');
    assert.match(html, /localStorage\.getItem\('mart-theme'\)/);
    assert.match(html, /classList\.add\('dark'\)[\s\S]*?classList\.remove\('dark'\)/);
    assert.match(html, /setAttribute\('content', isDark \? '#18191a' : '#f7f8fa'\)/);
    assert.match(html, /!window\.location\.search/);
    const rootBranch = app.slice(app.indexOf("if (path === '/') {"), app.indexOf('// Unrecognized/private routes'));
    const signedOutRoot = rootBranch.slice(rootBranch.indexOf('if (!welcomeSeen) {'));
    const loginNormalizeAt = signedOutRoot.indexOf('if (!window.location.search)');
    const lastViewAt = signedOutRoot.indexOf('LAST_VIEW_KEY');
    assert.ok(loginNormalizeAt >= 0 && lastViewAt > loginNormalizeAt);
  });

  test('the inline splash fallback cannot be blocked by boot state', () => {
    const html = readSrc('../index.html');
    assert.doesNotMatch(html, /if \(window\.__gokezBooted\) return;/);
    assert.match(html, /Last-resort fallback:[\s\S]*?must never leave the customer staring at the splash forever/);
    assert.match(html, /var splash = document\.getElementById\('app-splash'\);/);
    assert.match(html, /window\.__gokezBooted && root && root\.childElementCount > 0/);
  });

  test('a stale installed PWA swaps on cold launch even in silent mode', () => {
    const hook = readSrc('../src/hooks/useAppUpdate.ts');
    assert.match(hook, /const coldStale = first && stale;/);
    assert.match(hook, /if \(coldStale \|\| updateMode === 'force'\) forceSwap\(\);/);
    assert.match(hook, /else stageUpdate\(\);/);
  });

  test('the mobile app shell uses four compact tabs and a shared brand theme', () => {
    const nav = readSrc('../src/components/BottomNav.tsx');
    const sheet = readSrc('../src/components/CatalogSearchSheet.tsx');
    const css = readSrc('../src/index.css');
    const html = readSrc('../index.html');
    const manifest = JSON.parse(readSrc('../public/manifest.json'));
    assert.equal((nav.match(/label: '/g) || []).length, 3);
    assert.match(nav, /Freshness/);
    assert.match(nav, /grid-cols-3/);
    assert.match(nav, /rounded-\[30px\] bg-white/);
    assert.match(nav, /rounded-full bg-white/);
    assert.match(nav, /aria-label="Freshness"/);
    assert.match(nav, /src="\/fresh_icon\.webp"/);
    assert.match(nav, /h-12 w-12 shrink-0/);
    assert.match(nav, /h-10 w-10 object-contain/);
    assert.match(nav, /ring-2 ring-gokez-600/);
    assert.doesNotMatch(nav, /bg-white\/|backdrop-blur/);
    assert.match(nav, /shadow-\[0_6px_24px/);
    assert.match(css, /left: var\(--app-bottom-nav-side, 1rem\)/);
    assert.match(css, /bottom: calc\(var\(--app-bottom-nav-gap, 0\.75rem\) \+ env\(safe-area-inset-bottom, 0px\)\)/);
    assert.match(nav, /onFreshness/);
    assert.doesNotMatch(nav, /id: 'explore'|id: 'orders'|nav-veg-icon/);
    assert.match(sheet, /compact-tabs/);
    assert.doesNotMatch(sheet, /CategoryIcon/);
    assert.match(css, /--app-bottom-nav-h: 3\.5rem/);
    assert.match(css, /\.app-shell\.has-bottom-nav \.app-scroll/);
    assert.match(css, /\.compact-tab\[aria-selected="true"\]/);
    assert.doesNotMatch(css, /\.nav-veg-icon/);
    assert.doesNotMatch(html, /fresh_icon\.webp/);
    assert.equal(manifest.theme_color, '#f7f8fa');
    assert.equal(manifest.background_color, '#FFD34D');
  });

  test('scrolling restores the original grid-template-rows header collapse and the nav idle hide', () => {
    const chrome = readSrc('../src/utils/useScrollChrome.ts');
    const css = readSrc('../src/index.css');
    const navbar = readSrc('../src/components/Navbar.tsx');
    const app = readSrc('../src/App.tsx');
    const nav = readSrc('../src/components/BottomNav.tsx');
    assert.match(chrome, /hidden: boolean/);
    assert.match(chrome, /navHidden: hidden && !atEnd && idleHidden/);
    assert.match(chrome, /IDLE_NAV_HIDE_MS/);
    assert.match(css, /transition: grid-template-rows 220ms cubic-bezier\(0\.32, 0\.72, 0, 1\);/);
    assert.match(css, /header\.band-collapsed \.band-row/);
    assert.match(navbar, /deliveryHidden/);
    assert.match(navbar, /grid-rows-\[0fr\] sm:grid-rows-\[1fr\]/);
    assert.doesNotMatch(navbar, /text-\[13px\] font-extrabold/);
    assert.match(app, /deliveryHidden=\{chromeHidden\}/);
    assert.match(nav, /whitespace-nowrap text-\[11px\]/);
    assert.doesNotMatch(nav, /truncate text-\[11px\]/);
    assert.match(nav, /h-6 w-6/);
    assert.match(nav, /width=\{24\} height=\{24\}/);
  });

  test('the effective light route uses the resolved route, not the raw path', () => {
    const previous = (globalThis as any).localStorage;
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    };
    try {
      assert.equal(isEffectiveAlwaysLightRoute('/login', ''), true);
      assert.equal(isEffectiveAlwaysLightRoute('/welcome', ''), true);
      assert.equal(isEffectiveAlwaysLightRoute('/permissions', ''), true);
      assert.equal(isEffectiveAlwaysLightRoute('/', ''), true);
      store.set('gokez_mart_welcome_seen_v1', 'true');
      assert.equal(isEffectiveAlwaysLightRoute('/', ''), true);
      assert.equal(isEffectiveAlwaysLightRoute('/', '?utm_source=qr'), false);
      store.set('mart-customer-auth', JSON.stringify({ state: { isLoggedIn: true }, version: 0 }));
      assert.equal(isEffectiveAlwaysLightRoute('/', ''), false);
      assert.equal(isEffectiveAlwaysLightRoute('/login', ''), true);
    } finally {
      (globalThis as any).localStorage = previous;
    }
  });

  test('otp verification heading keeps clear space above the code boxes', () => {
    const loginFlow = readSrc('../src/components/LoginFlow.tsx');
    assert.match(loginFlow, /OTP Verification[\s\S]*?className="mt-6 space-y-2"/);
    assert.equal((loginFlow.match(/otpRefs\.current\[[^\]]+\]\?\.focus\(\{ preventScroll: true \}\)/g) || []).length, 3);
    assert.doesNotMatch(loginFlow, /otpRefs\.current\[[^\]]+\]\?\.focus\(\)/);
  });

  test('orders is an account sub-page rather than a main nav tab', () => {
    const bottomNav = readSrc('../src/components/BottomNav.tsx');
    const navbar = readSrc('../src/components/Navbar.tsx');
    const account = readSrc('../src/pages/AccountPage.tsx');
    const orders = readSrc('../src/pages/OrderHistoryPage.tsx');
    const app = readSrc('../src/App.tsx');

    assert.doesNotMatch(bottomNav, /id: 'orders'/);
    assert.doesNotMatch(navbar, /id: 'orders'/);
    assert.match(account, /onClick=\{\(\) => navigate\('\/orders'\)\}[\s\S]*?<span>Orders<\/span>/);
    assert.match(account, /buildWhatsAppLink[\s\S]*?>Support<\/span>|>Support<\/span>[\s\S]*?buildWhatsAppLink/);

    const suggestion = account.indexOf('>Suggest a product</span>');
    const grievance = account.indexOf('>Submit a grievance</span>');
    const about = account.indexOf("navigate('/about/')");
    assert.ok(suggestion > -1);
    assert.ok(suggestion < grievance);
    assert.ok(grievance < about);

    assert.match(orders, /<PageHeader title="Orders"/);
    assert.match(orders, /const sortLatestFirst[\s\S]*?activeOrders[\s\S]*?historyOrders/);
    assert.doesNotMatch(orders, />Current</);
    assert.doesNotMatch(orders, />History</);
    assert.doesNotMatch(orders, /bandTabs|inlineTabs|activeTab|pastSearch|isRecentlyDelivered/);

    assert.match(app, /accountSubPage = [^\n]*\|\| view === 'orders'/);
    assert.match(app, /bottomNavHidden=\{navHidden \|\| \(view as string\) === 'product' \|\| view === 'orders'\}/);
    assert.ok(app.includes("&& view !== 'orders' ? ("));
    assert.match(app, /pushState\(\{\}, '', '\/account'\)/);
  });

  test('the account version label follows package.json at build time', () => {
    const account = readSrc('../src/pages/AccountPage.tsx');
    assert.match(account, /App version/);
    assert.match(account, /v\{__APP_VERSION__\}/);
    assert.match(readSrc('../vite.config.ts'), /__APP_VERSION__: JSON\.stringify\(pkg\.version\)/);
    assert.match(readSrc('../src/vite-env.d.ts'), /declare const __APP_VERSION__: string/);
  });
});
