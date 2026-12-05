import { createClient, isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";
import { CLOUD_CONFIGURED, SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

/** Null when running in demo mode (no Supabase keys configured). */
export const supabase: SupabaseClient | null = CLOUD_CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "taadipos-auth" },
    })
  : null;

const AUTH_KEY = "taadipos-auth";

/**
 * The shop login saved on this device, read straight from storage: no internet, no waiting.
 * The online pass inside it lasts 1 hour and is renewed over the internet. With no internet it simply
 * can't be renewed yet, which does NOT mean the device was signed out, so offline tills keep working.
 * A real sign-out (password changed, "sign out other devices", Sign out button) removes it completely.
 */
export function savedLogin(): { email: string | null } | null {
  try {
    const s = JSON.parse(localStorage.getItem(AUTH_KEY) || "null") as { refresh_token?: string; user?: { email?: string } } | null;
    return s?.refresh_token ? { email: s.user?.email ?? null } : null;
  } catch { return null; }
}

/** Forget the saved login on this device, even with no internet (the online sign-out can't finish offline). */
export function forgetSavedLogin() {
  try { localStorage.removeItem(AUTH_KEY); localStorage.removeItem(AUTH_KEY + "-code-verifier"); localStorage.removeItem(AUTH_KEY + "-user"); } catch { /* ignore */ }
}

/** True when an auth error only means "no internet / server unreachable". */
export const isNetworkAuthError = (e: unknown) => isAuthRetryableFetchError(e);
