/** Shared helpers for /api/admin/* endpoints (platform admin only). */
import { json, rateLimited, sameOrigin } from "./security";

export interface Env { SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string; ASSETS: Fetcher; /** Workers AI (camera photo reader) */ AI?: Ai }

export interface AdminCtx {
  base: string;
  svc: Record<string, string>;
  rest: (path: string, init?: RequestInit) => Promise<Response>;
  rpc: (fn: string, body: unknown) => Promise<Response>;
}

/** Checks origin, rate limit and that the caller is a platform admin (2-step rule included). */
export async function requireAdmin(request: Request, env: Env): Promise<AdminCtx | Response> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "Server not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Cloudflare." }, 500);
  if (!sameOrigin(request)) return json({ error: "Requests from other websites are not allowed" }, 403);
  if (rateLimited(request, 30, 10 * 60_000)) return json({ error: "Too many requests. Wait a few minutes." }, 429);
  const base = env.SUPABASE_URL.replace(/\/$/, "");
  const svc = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" };
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not signed in" }, 401);
  // Ask the database with the caller's OWN token, so the 2-step-login rule (is_platform_admin) applies.
  const adm = await fetch(`${base}/rest/v1/rpc/is_platform_admin`, { method: "POST", headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" });
  if (!adm.ok || (await adm.json()) !== true) return json({ error: "Only the platform admin can do this (sign in again, and enter your 2-step code if it's on)" }, 403);
  return {
    base, svc,
    rest: (path, init = {}) => fetch(`${base}/rest/v1/${path}`, { ...init, headers: { ...svc, prefer: "return=representation", ...(init.headers ?? {}) } }),
    rpc: (fn, body) => fetch(`${base}/rest/v1/rpc/${fn}`, { method: "POST", headers: svc, body: JSON.stringify(body) }),
  };
}

/** Easy to read out over the phone, e.g. "Mango-7391-Kente". About 40 bits of randomness; it only lives until first sign-in. */
const WORDS = ["Mango", "Cocoa", "Kente", "Palm", "Harbour", "Lagoon", "Volta", "Fante", "Okra", "Plantain", "Cedi", "Sunset", "Ocean", "Baobab", "Pepper", "Yam", "Coconut", "Banku", "Kenkey", "Shito", "Sekondi", "Anaji", "Effia", "Tema"];
export function tempPassword(): string {
  const r = crypto.getRandomValues(new Uint32Array(3));
  const i = r[0]! % WORDS.length, j = (i + 1 + (r[2]! % (WORDS.length - 1))) % WORDS.length; // two different words
  return `${WORDS[i]}-${String(1000 + (r[1]! % 9000))}-${WORDS[j]}`;
}

export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

export async function readJson<T>(request: Request): Promise<T | null> {
  try { return (await request.json()) as T; } catch { return null; }
}
