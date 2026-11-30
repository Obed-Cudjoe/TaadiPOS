/** Staff PINs: slow salted hashes (see pinhash.ts) + a lock-out after wrong tries on this device. */
export { hashPin, verifyPin, isLegacyHash, PIN_ITERATIONS } from "./pinhash";

// ---------------------------------------------------------------- wrong-PIN lock-out (per device)
const KEY = "taadi-pin-fails";
interface Fails { n: number; t: number }
const read = (): Fails => { try { return JSON.parse(localStorage.getItem(KEY) || "") as Fails; } catch { return { n: 0, t: 0 }; } };
/** Seconds the keypad must stay locked. 5 free tries, then 30 s, 60 s, 2 min, … up to 15 min. */
export function pinWaitSeconds(): number {
  const f = read();
  if (f.n < 5) return 0;
  const lock = Math.min(15 * 60, 30 * 2 ** (f.n - 5)) * 1000;
  return Math.max(0, Math.ceil((f.t + lock - Date.now()) / 1000));
}
export const pinFailed = () => { const f = read(); localStorage.setItem(KEY, JSON.stringify({ n: f.n + 1, t: Date.now() })); };
export const pinOk = () => localStorage.removeItem(KEY);
