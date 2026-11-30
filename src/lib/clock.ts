/**
 * TRUSTED CLOCK for the rent lock.
 * Each sync learns the server's time. The till then never believes a date EARLIER than the latest
 * time it has seen, so setting the phone's date back doesn't unlock an unpaid till.
 * (The database also checks dates itself, see shop_lock_at() in migration 0003.)
 */
const OFF = "taadi-clock-offset", HI = "taadi-clock-seen";
const num = (k: string) => Number(localStorage.getItem(k) || 0) || 0;

export function trustedNow(): Date {
  const t = Math.max(Date.now() + num(OFF), num(HI));
  try { if (t > num(HI)) localStorage.setItem(HI, String(t)); } catch { /* private mode */ }
  return new Date(t);
}

/** Call with the server's time (ms) right after fetching it. */
export function learnServerTime(serverMs: number, roundTripMs = 0) {
  if (!Number.isFinite(serverMs)) return;
  const offset = serverMs + roundTripMs / 2 - Date.now();
  localStorage.setItem(OFF, String(Math.round(offset)));
  if (serverMs > num(HI)) localStorage.setItem(HI, String(serverMs));
}

export function resetClock() { localStorage.removeItem(OFF); localStorage.removeItem(HI); }
