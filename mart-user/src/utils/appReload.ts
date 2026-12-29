import { useLoginFlowStore } from '../store/loginFlowStore';

let reloadRequested = false;
let deferredForOtp = false;

/** True once a build-swap reload has been started in this document. */
export function isReloadRequested(): boolean {
  return reloadRequested;
}

/**
 * The single entry point for every "move to the new build" reload, shared by the
 * service worker's GOKEZ_FORCE_RELOAD message and useAppUpdate's version check.
 * Two independent reload paths used to race and could reload twice, or reload
 * before the new worker was ready.
 *
 * A reload without a connection can land on the browser's offline page on iOS,
 * and reloading during OTP would throw away the code the customer is typing, so
 * both are deferred rather than started.
 */
export function requestBuildReload(): boolean {
  if (reloadRequested) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    window.addEventListener('online', () => requestBuildReload(), { once: true });
    return false;
  }
  if (useLoginFlowStore.getState().getActiveOtpFlow()) {
    deferredForOtp = true;
    return false;
  }
  reloadRequested = true;
  deferredForOtp = false;
  window.location.reload();
  return true;
}

/** Call when the OTP flow ends so a build swap deferred for it can proceed. */
export function flushDeferredReload(): boolean {
  if (!deferredForOtp) return false;
  deferredForOtp = false;
  return requestBuildReload();
}
