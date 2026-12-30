import { useEffect, useRef } from 'react';
import { useLoginFlowStore } from '../store/loginFlowStore';
import { useUpdateStore } from '../store/updateStore';
import { markSplashSwapPending, clearSplashSwapPending, hideSplash } from '../utils/splash';
import { flushDeferredReload, isReloadRequested, requestBuildReload } from '../utils/appReload';

const POLL_INTERVAL = 2 * 60 * 1000; // 2 minutes
// How long a swap may hold the splash. A worker that cannot install (offline,
// flaky deploy) must not leave the customer staring at a splash; bounded above
// the install timeout so the swap always settles first.
const SWAP_HOLD_MS = 9 * 1000;
// A new worker precaches the whole app before skipWaiting. Waiting briefly for
// activation lands the reload on the new build without holding the splash on a
// slow connection.
const SWAP_INSTALL_TIMEOUT_MS = 8 * 1000;

// Deploy mode, refreshed from /update-policy.json on every poll. This is the
// single runtime switch for how a new build reaches running clients:
//   silent (default) — apply on the next open / when the app goes to background.
//   force            — reload the running app immediately, even mid-session, so
//                      an open tab or installed PWA never has to be closed.
let updateMode: 'silent' | 'force' = 'silent';
let hiddenListenerAttached = false;

// The build this bundle was produced from. Stamped in at build time (see the
// version plugin in vite.config.ts) and the same id the server writes to
// /version.json.
//
// This is what makes a cold launch work. Before, the app only compared two
// polls of the server's version, so the very first poll of a session could
// never be a change: an installed PWA opened after a deploy was shown the
// stale app until the second poll, minutes later. Comparing against the
// build the app is actually running detects that on the first check.
const MY_BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : '';

/**
 * Guard against a reload loop without trapping a device on a stale build.
 *
 * A swap is tracked by the build it is trying to reach, with a bounded number
 * of attempts per window. Marking the *old* build as swapped (the previous
 * approach) meant that if the first reload landed back on the old build -- a
 * slow worker install, a failed precache, a deploy in flight -- the session
 * would refuse to ever swap again and the customer stayed on a broken build.
 * Now a failed attempt can be retried, while a target that keeps failing is
 * left alone.
 */
const SWAP_GUARD_KEY = 'mart-build-swap';
const SWAP_LOOP_WINDOW_MS = 60_000;
const MAX_SWAP_ATTEMPTS = 3;

interface SwapAttempt {
  target: string;
  attempts: number;
  at: number;
}

function readSwapAttempt(): SwapAttempt | null {
  try {
    const rec = JSON.parse(sessionStorage.getItem(SWAP_GUARD_KEY) || 'null');
    if (rec && typeof rec.target === 'string' && typeof rec.attempts === 'number' && typeof rec.at === 'number') {
      return rec as SwapAttempt;
    }
  } catch {}
  return null;
}

function shouldAttemptSwap(target: string): boolean {
  try {
    const rec = readSwapAttempt();
    if (!rec || rec.target !== target || Date.now() - rec.at >= SWAP_LOOP_WINDOW_MS) return true;
    return rec.attempts < MAX_SWAP_ATTEMPTS;
  } catch {
    return true;
  }
}

function recordSwapAttempt(target: string): void {
  try {
    const rec = readSwapAttempt();
    const attempts = rec && rec.target === target && Date.now() - rec.at < SWAP_LOOP_WINDOW_MS
      ? rec.attempts + 1
      : 1;
    sessionStorage.setItem(SWAP_GUARD_KEY, JSON.stringify({ target, attempts, at: Date.now() }));
  } catch {}
}

function clearSwapGuard(): void {
  try { sessionStorage.removeItem(SWAP_GUARD_KEY); } catch {}
}

export function useAppUpdate() {
  const currentVersion = useRef<string | null>(null);
  const otpPhone = useLoginFlowStore(state => state.phone);
  const otpExpiresAt = useLoginFlowStore(state => state.expiresAt);
  const isOtpFlowActive = Boolean(otpPhone && otpExpiresAt && otpExpiresAt > Date.now());

  const requestReload = () => { requestBuildReload(); };

  // Stage a silent update until the customer takes the app to the background.
  const stageUpdate = () => {
    if (isReloadRequested() || hiddenListenerAttached) return;
    hiddenListenerAttached = true;
    const onHidden = () => {
      if (isReloadRequested()) {
        document.removeEventListener('visibilitychange', onHidden);
        hiddenListenerAttached = false;
        return;
      }
      if (document.visibilityState === 'hidden') requestReload();
    };
    document.addEventListener('visibilitychange', onHidden);
  };

  // Force mode / cold stale launch: wait for the new service worker to actually
  // activate before reloading. The worker installs its full asset manifest first
  // and only then calls skipWaiting, so an activated worker means the reload
  // lands on a complete, matching build. If it cannot install, show the app we
  // have (its cache is still intact) and let the next poll retry -- a blind
  // reload into the same stale build would only burn an attempt.
  const forceSwap = () => {
    if (isReloadRequested()) return;
    let settled = false;
    let swapped = false;
    let installTimer: number | undefined;
    markSplashSwapPending();
    useUpdateStore.getState().set({ swapPending: true });
    const finish = (didSwap: boolean) => {
      if (settled) return;
      settled = true;
      if (installTimer !== undefined) window.clearTimeout(installTimer);
      clearSplashSwapPending();
      useUpdateStore.getState().set({ swapPending: false });
      if (!didSwap) hideSplash();
    };
    const swap = () => {
      if (swapped) return;
      swapped = true;
      finish(true);
      requestReload();
    };
    window.setTimeout(() => finish(false), SWAP_HOLD_MS);
    installTimer = window.setTimeout(() => finish(false), SWAP_INSTALL_TIMEOUT_MS);
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistration().then(async (reg) => {
          if (!reg) { finish(false); return; }
          try { await reg.update(); } catch { finish(false); return; }
          const worker = reg.installing || reg.waiting;
          if (!worker) { finish(false); return; }
          if (worker.state === 'activated') { swap(); return; }
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') swap();
            else if (worker.state === 'redundant') finish(false);
          });
        }).catch(() => finish(false));
      } else {
        finish(false);
      }
    } catch {
      finish(false);
    }
  };

  const check = async (openTime = false) => {
    // Ask the browser for a fresh worker on EVERY poll, before any early
    // return below: it only re-checks sw.js on its own roughly once a day, and
    // a skipped update() means an installed PWA can miss a deploy entirely.
    try {
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        registration?.update().catch(() => {});
      }
    } catch {}

    // Read the deploy mode first, so the reload decision below uses the mode of
    // the build the edge is actually serving. Any failure keeps the last known
    // mode (default silent), so a missing policy can never force a reload.
    try {
      const policyRes = await fetch(`/update-policy.json?t=${Date.now()}`, { cache: 'no-store' });
      if (policyRes.ok) {
        const policy = await policyRes.json();
        updateMode = policy?.mode === 'force' ? 'force' : 'silent';
      }
    } catch {}
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { v } = await res.json();
      const first = currentVersion.current === null;
      const seen = currentVersion.current;

      // Is the build this app is running the build the server is serving? This
      // is the check that matters on a cold launch: the very first poll of a
      // session can never be a *change* in the server's version, because there
      // is no previous value to compare against -- but the running build can
      // still be older than what the server serves.
      const stale = Boolean(MY_BUILD) && Boolean(v) && v !== MY_BUILD;
      const coldStale = first && stale;

      // Report the state so the launch splash knows whether it may come down.
      useUpdateStore.getState().set({ checked: true, stale, mode: updateMode });
      if (!stale) { clearSwapGuard(); return; }

      // A new deploy shows up two ways: the server's version changed since the
      // last poll, or this build is not the one being served.
      const changed = stale || (!first && seen !== v);
      if (!changed) return;

      // Leave a target alone after repeated failed swaps instead of looping.
      if (!shouldAttemptSwap(v)) {
        useUpdateStore.getState().set({ checked: true, stale: false, mode: updateMode, swapPending: false });
        return;
      }
      recordSwapAttempt(v);

      // Record the new id so a later poll cannot trigger the same swap twice.
      currentVersion.current = v;
      // Every open / foreground and force mode land the new build now; silent
      // in-session polls still wait for the app to be hidden.
      if (openTime || coldStale || updateMode === 'force') forceSwap();
      else stageUpdate();
    } catch {}
  };

  useEffect(() => {
    check(true);
    const interval = setInterval(() => check(), POLL_INTERVAL);
    // Re-check when user brings app to foreground -- critical for iOS PWA
    const onVisible = () => { if (document.visibilityState === 'visible') check(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    // The worker ships with skipWaiting()/clients.claim(), so a new deploy can
    // take control of an already-open app. Stage the swap the same quiet way.
    // Skip the very first load, where the app starts uncontrolled and there is
    // nothing to refresh.
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
    const onControllerChange = () => {
      // A swap can be noticed here too; honor the same deploy mode.
      if (updateMode === 'force') requestReload();
      else stageUpdate();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
  }, []);

  useEffect(() => {
    if (!isOtpFlowActive) flushDeferredReload();
  }, [isOtpFlowActive]);
}
