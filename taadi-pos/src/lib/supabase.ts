import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CLOUD_CONFIGURED, SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

/** Null when running in demo mode (no Supabase keys configured). */
export const supabase: SupabaseClient | null = CLOUD_CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "taadipos-auth" },
    })
  : null;
