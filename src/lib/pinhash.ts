/**
 * Staff PINs, stored as a SLOW, SALTED hash (PBKDF2-SHA256, 100 000 rounds, random salt).
 * Format:  p2$100000$<salt base64>$<hash base64>
 *
 * The raw PIN is never saved. Older tills stored a fast sha256(shopId:pin); those still work and
 * are upgraded automatically the next time that person unlocks the till.
 *
 * Honest note: a 4-digit PIN has only 10 000 possibilities. The slow hash, the lock-out after wrong
 * tries and the database rules make guessing much harder, but the real protection for a shop is
 * the shop's sign-in password and keeping devices physically safe.
 *
 * Pure crypto: used by the browser AND the Cloudflare Worker (no DOM / Dexie imports).
 */
export const PIN_ITERATIONS = 100_000; // Cloudflare Workers allow at most 100 000 PBKDF2 rounds

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(shopId: string, pin: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(`${shopId}:${pin}`), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

async function legacySha256(shopId: string, pin: string) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(`${shopId}:${pin}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** constant-time compare */
function same(a: Uint8Array | string, b: Uint8Array | string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= (typeof a === "string" ? a.charCodeAt(i) : a[i]!) ^ (typeof b === "string" ? (b as string).charCodeAt(i) : (b as Uint8Array)[i]!);
  return d === 0;
}

export async function hashPin(shopId: string, pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const h = await pbkdf2(shopId, pin, salt, PIN_ITERATIONS);
  return `p2$${PIN_ITERATIONS}$${b64(salt)}$${b64(h)}`;
}

export const isLegacyHash = (stored: string) => !stored.startsWith("p2$");

export async function verifyPin(shopId: string, pin: string, stored: string): Promise<boolean> {
  if (!stored) return false;
  if (isLegacyHash(stored)) return same(await legacySha256(shopId, pin), stored);
  const [, it, salt, hash] = stored.split("$");
  const iterations = Number(it);
  if (!salt || !hash || !(iterations > 0 && iterations <= 1_000_000)) return false;
  return same(await pbkdf2(shopId, pin, unb64(salt), iterations), unb64(hash));
}
