import { supabase } from "./supabase";

export interface AiReading { name: string; brand: string; size: string; category: string; barcode: string; digits_seen: string }

/** Sends a camera photo to the TaadiPOS photo reader (Cloudflare Workers AI). Needs internet. */
export async function readPhoto(image: string, mode: "name" | "digits", categories: string[] = []): Promise<AiReading> {
  if (!navigator.onLine) throw new Error("No internet. Type or say the name instead.");
  const headers: Record<string, string> = { "content-type": "application/json" };
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined;
  if (token) headers.authorization = `Bearer ${token}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const r = await fetch("/api/ai/read", { method: "POST", headers, body: JSON.stringify({ image, mode, categories }), signal: ctrl.signal });
    const data = (await r.json().catch(() => ({}))) as Partial<AiReading> & { error?: string };
    if (!r.ok) throw new Error(data.error || "Couldn't read the photo. Try again.");
    return { name: data.name ?? "", brand: data.brand ?? "", size: data.size ?? "", category: data.category ?? "", barcode: data.barcode ?? "", digits_seen: data.digits_seen ?? "" };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("The internet is slow. Try again, or type the name.");
    throw e;
  } finally { clearTimeout(t); }
}
