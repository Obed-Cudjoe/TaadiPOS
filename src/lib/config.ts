/**
 * App configuration read from Vite env vars (set in .env.local for dev; .env.production is used by `cf deploy` builds).
 * If Supabase keys are missing, TaadiPOS runs in DEMO MODE: everything works, but data stays on this device.
 */
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || "";
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || "";
export const CLOUD_CONFIGURED =
  SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR-PROJECT") && SUPABASE_ANON_KEY.length > 20;

/** Your contact details, shown on the website and on a shop's lock screen when rent is overdue. */
export const OWNER_PHONE = (import.meta.env.VITE_OWNER_PHONE as string | undefined) || "233240000000";
export const OWNER_NAME = (import.meta.env.VITE_OWNER_NAME as string | undefined) || "TaadiPOS Support";

export const APP_NAME = "TaadiPOS";

/** Rental plans (Ghana cedis per month, paid in cash). Edit freely. */
export const PLANS = {
  starter: { name: "Starter", fee: 120, blurb: "Kiosks & small provision shops", tills: 1, staff: 2 },
  standard: { name: "Standard", fee: 200, blurb: "Busy shops, pharmacies & boutiques", tills: 2, staff: 6 },
  supermarket: { name: "Supermarket", fee: 350, blurb: "Mini-marts & wholesale with many tills", tills: 5, staff: 20 },
} as const;
export type PlanKey = keyof typeof PLANS;
/** One more device on top of the plan (phone, tablet or laptop), GH₵ per month. */
export const EXTRA_DEVICE_FEE = 50;
