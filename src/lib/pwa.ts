import { useEffect, useSyncExternalStore } from "react";
import { registerSW } from "virtual:pwa-register";

/**
 * App updates without interrupting work.
 * A new version downloads quietly in the background. It is switched on only:
 *  • straight away on public pages (home, /demo), where nothing is being typed;
 *  • on the PIN / sign-in screens (nobody is mid-sale);
 *  • or when the user taps "Update now" on the banner.
 * Before, the page reloaded itself the moment the download finished, which could
 * close an open form or empty the cart in the middle of a sale.
 */
let ready = false;
const subs = new Set<() => void>();
let updateSW: ((reload?: boolean) => Promise<void>) | undefined;

const safePage = () => !/^\/(app|admin)(\/|$)/.test(location.pathname);

export function initPWA() {
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      ready = true;
      subs.forEach((f) => f());
      if (safePage()) applyUpdate();
    },
    onRegisteredSW(_url, reg) {
      // Tills stay open all day: look for a new version every 30 minutes
      if (reg) setInterval(() => { if (navigator.onLine) void reg.update().catch(() => {}); }, 30 * 60 * 1000);
    },
  });
}

export function applyUpdate() {
  if (updateSW) void updateSW(true);
  else location.reload();
}

export function useUpdateReady() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => ready, () => false);
}

/** Put on screens where nothing can be lost (PIN pad, sign-in): applies a waiting update at once. */
export function useApplyUpdateWhenIdle() {
  const isReady = useUpdateReady();
  useEffect(() => { if (isReady) applyUpdate(); }, [isReady]);
}
