/**
 * Messages from TaadiPOS (the admin) shown at the top of every shop's app:
 * "New feature", "Rent reminder", "We're closed on Monday", "Bring a shop, get a month free"...
 *
 *  - Cloud shops read them from Supabase (the server only returns messages for THIS shop / plan that are live now).
 *  - The last list is kept on the device, so the banner still shows with no internet.
 *  - A shop can close a message; it stays closed on that device.
 *  - Demo: the admin demo preview writes to this browser, so you can post in /admin and see it in /demo.
 */
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type AnnTone = "info" | "new" | "warning";
export type AnnTarget = "all" | "starter" | "standard" | "supermarket" | "shop";
export interface Announcement {
  id: string;
  title: string;
  body: string;
  tone: AnnTone;
  target: AnnTarget;
  shop_id?: string | null;
  starts_at: string;
  ends_at?: string | null;
  created_at: string;
}

export const DEMO_ANN_KEY = "taadipos-demo-announcements";
const CACHE_KEY = "taadipos-ann-cache";
const DISMISS_KEY = "taadipos-ann-dismissed";

export const isLive = (a: Pick<Announcement, "starts_at" | "ends_at">, now = Date.now()) =>
  new Date(a.starts_at).getTime() <= now && (!a.ends_at || new Date(a.ends_at).getTime() > now);

const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) || "null") as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full: ignore */ } };

/** What the demo shop sees before anyone posts from the admin demo. */
const DEMO_DEFAULT: Announcement[] = [{
  id: "demo-referral", title: "Bring a shop, get a month free 🎁",
  body: "Tell another shop owner about TaadiPOS. When they pay their first rent, your next month is free.",
  tone: "new", target: "all", starts_at: "2026-01-01T00:00:00Z", ends_at: null, created_at: "2026-01-01T00:00:00Z",
}];

export const demoAnnouncements = (): Announcement[] => read<Announcement[] | null>(DEMO_ANN_KEY, null) ?? DEMO_DEFAULT;
export const saveDemoAnnouncements = (list: Announcement[]) => write(DEMO_ANN_KEY, list);

/** Live messages for this shop (newest first), not yet closed on this device. */
export function useAnnouncements(mode: "cloud" | "demo" | "none", plan?: string | null) {
  const [list, setList] = useState<Announcement[]>(() => (mode === "cloud" ? read<Announcement[]>(CACHE_KEY, []) : []));
  const [dismissed, setDismissed] = useState<string[]>(() => read<string[]>(DISMISS_KEY, []));

  useEffect(() => {
    if (mode === "none") return;
    let stop = false;
    const load = async () => {
      if (mode === "demo") {
        const l = demoAnnouncements().filter((a) => a.target === "all" || a.target === (plan ?? "standard"));
        if (!stop) setList(l);
        return;
      }
      if (!supabase || !navigator.onLine) return;
      const { data, error } = await supabase.from("announcements").select("id,title,body,tone,target,shop_id,starts_at,ends_at,created_at")
        .order("starts_at", { ascending: false }).limit(5);
      if (error || stop) return; // server not updated yet / offline: keep the saved list
      write(CACHE_KEY, data);
      setList(data as Announcement[]);
    };
    void load();
    const t = setInterval(load, 15 * 60_000);
    const on = () => void load();
    window.addEventListener("online", on);
    window.addEventListener("storage", on); // demo: admin tab posted a message
    return () => { stop = true; clearInterval(t); window.removeEventListener("online", on); window.removeEventListener("storage", on); };
  }, [mode, plan]);

  const visible = list.filter((a) => isLive(a) && !dismissed.includes(a.id));
  const dismiss = (id: string) => { const d = [...dismissed, id].slice(-50); setDismissed(d); write(DISMISS_KEY, d); };
  return { visible, dismiss };
}
