import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readSrc = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('deploy recovery without customer action', () => {
  test('the service worker installs only a complete, validated cache', () => {
    const sw = readSrc('../public/sw.js');
    assert.match(sw, /function isSafeAsset\(url, response\)/);
    assert.match(sw, /return !type\.includes\('text\/html'\)/);
    assert.match(sw, /if \(!isSafeAsset\(url, response\)\) \{ failed\.push\(url\); continue; \}/);
    assert.match(sw, /if \(failed\.length\) throw new Error\(`Incomplete precache: \$\{failed\.length\} assets failed`\)/);
    assert.match(sw, /if \(!\(await own\.match\('\/'\)\) && !\(await own\.match\('\/index\.html'\)\)\) return;/);
  });

  test('the service worker never mixes builds in its caches', () => {
    const sw = readSrc('../public/sw.js');
    assert.doesNotMatch(sw, /cache\.put\('\/index\.html', networkResponse\.clone\(\)\)/);
    assert.match(sw, /const own = await caches\.open\(CACHE_NAME\);\s+const cached = await own\.match\(e\.request\);/);
    assert.match(sw, /const RECOVERY_KEY = `\/recovered-\$\{CACHE_NAME\}`/);
  });

  test('the service worker never serves or caches a redirected navigation', () => {
    const sw = readSrc('../public/sw.js');
    assert.doesNotMatch(sw, /^\s+'\/index\.html',$/m);
    assert.match(sw, /function isRedirect\(response\) \{\s+return Boolean\(response\.redirected\) \|\| response\.type === 'opaqueredirect';/);
    assert.match(sw, /if \(!response\.ok \|\| isRedirect\(response\)\) return false;/);
    assert.match(sw, /if \(cachedShell && isRedirect\(cachedShell\)\) cachedShell = null;/);
    assert.match(sw, /if \(networkResponse && networkResponse\.ok && !isRedirect\(networkResponse\)\) return networkResponse;/);
  });

  test('a stale build can retry a swap instead of being trapped for the session', () => {
    const hook = readSrc('../src/hooks/useAppUpdate.ts');
    assert.match(hook, /const SWAP_GUARD_KEY = 'mart-build-swap';/);
    assert.match(hook, /function shouldAttemptSwap\(target: string\): boolean/);
    assert.match(hook, /function recordSwapAttempt\(target: string\): void/);
    assert.match(hook, /if \(!stale\) \{ clearSwapGuard\(\); return; \}/);
    assert.match(hook, /if \(!shouldAttemptSwap\(v\)\)/);
    assert.match(hook, /recordSwapAttempt\(v\);/);
    assert.doesNotMatch(hook, /alreadySwapped|markSwapped/);
  });

  test('the root shell is served from the current build cache while the network refreshes', () => {
    const sw = readSrc('../public/sw.js');
    assert.match(sw, /new URL\(e\.request\.url\)\.pathname === '\/' && cachedShell/);
    assert.match(sw, /e\.waitUntil\(fetch\(e\.request, \{ cache: 'no-store' \}\)\.catch\(\(\) => \{\}\)\);/);
    assert.match(sw, /return cachedShell;/);
  });

  test('a swap reloads only once the new worker is activated', () => {
    const hook = readSrc('../src/hooks/useAppUpdate.ts');
    assert.match(hook, /const SWAP_INSTALL_TIMEOUT_MS = 8 \* 1000;/);
    assert.match(hook, /const check = async \(openTime = false\) => \{/);
    assert.match(hook, /if \(openTime \|\| coldStale \|\| updateMode === 'force'\) forceSwap\(\);/);
    assert.match(hook, /check\(true\);/);
    assert.match(hook, /if \(worker\.state === 'activated'\) \{ swap\(\); return; \}/);
    assert.match(hook, /if \(worker\.state === 'activated'\) swap\(\);/);
    assert.doesNotMatch(hook, /window\.setTimeout\(swap, 4000\)/);
  });

  test('the service worker and version check share one reload guard', () => {
    const reload = readSrc('../src/utils/appReload.ts');
    const push = readSrc('../src/services/push.ts');
    const hook = readSrc('../src/hooks/useAppUpdate.ts');
    assert.match(reload, /export function requestBuildReload\(\): boolean/);
    assert.match(reload, /if \(reloadRequested\) return false;/);
    assert.match(reload, /if \(useLoginFlowStore\.getState\(\)\.getActiveOtpFlow\(\)\)/);
    assert.match(push, /requestBuildReload\(\)/);
    assert.match(hook, /requestBuildReload\(\)/);
    assert.doesNotMatch(push, /window\.location\.reload\(\)/);
  });

  test('the inline boot watchdog leaves an in-flight swap alone', () => {
    const html = readSrc('../index.html');
    assert.match(html, /splash\.getAttribute\('data-swapping'\) === '1'\) return;/);
  });
});
