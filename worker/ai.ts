/**
 * POST /api/ai/read  { image: "data:image/jpeg;base64,…", mode: "name" | "digits", categories?: string[] }
 *
 * The camera "AI reader" for the Add-with-camera screen:
 *  · mode "name"   → reads the product NAME (brand + product + size) from a photo of the package
 *  · mode "digits" → reads the NUMBERS printed under a barcode that is too small/blurred to scan
 * Uses Cloudflare Workers AI (vision model). Photos are not stored anywhere.
 * Limits: a real shop 80 photos/day; the public demo 12/day per internet connection.
 */
import { json, rateLimited, sameOrigin } from "./security";
import type { Env } from "./admin";

const MODELS = ["@cf/meta/llama-4-scout-17b-16e-instruct", "@cf/google/gemma-3-12b-it"] as const;
const SHOP_LIMIT = 80;
const DEMO_LIMIT = 12;

export function validBarcode(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13].includes(code.length)) return false;
  const d = code.split("").map(Number);
  const check = d.pop()!;
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Who is asking + have they photos left today? Returns an error Response, or null when OK. */
async function checkQuota(request: Request, env: Env): Promise<Response | null> {
  const base = env.SUPABASE_URL.replace(/\/$/, "");
  const svc = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" };
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  let key: string, limit: number;
  if (token) {
    // Ask the database with the caller's OWN token which shop they belong to
    const r = await fetch(`${base}/rest/v1/rpc/my_shop_id`, { method: "POST", headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" });
    const shop = r.ok ? ((await r.json()) as string | null) : null;
    if (!shop) return json({ error: "Please sign in to your shop again." }, 401);
    key = `shop:${shop}`; limit = SHOP_LIMIT;
  } else {
    key = `ip:${await sha(request.headers.get("cf-connecting-ip") ?? "unknown")}`; limit = DEMO_LIMIT;
  }
  const q = await fetch(`${base}/rest/v1/rpc/ai_take`, { method: "POST", headers: svc, body: JSON.stringify({ p_key: key, p_limit: limit }) });
  if (!q.ok) return null; // counter unavailable → don't block the shop
  if ((await q.json()) !== true)
    return json({ error: `You've used today's ${limit} photo readings. Type or say the name instead. It resets tomorrow.`, code: "limit" }, 429);
  return null;
}

function prompt(mode: "name" | "digits", categories: string[]) {
  if (mode === "digits")
    return `This photo shows a product barcode. Read the DIGITS printed under or beside the black bars (usually 13 digits, sometimes 8 or 12). Copy them exactly, digits only, no spaces. If you cannot read every digit clearly, return an empty string. Reply with JSON only: {"barcode_digits": "..."}`;
  return `You are helping a shopkeeper in Ghana add this product to her price list. Look at the package in the photo.
Return the name she would write: brand + product + size/weight if visible. Examples: "Milo Tin 400g", "Peak Milk Evaporated 160g", "Indomie Chicken Noodles 70g", "Voltic Water 1.5L", "Sunlight Washing Powder 500g".
Rules: Title Case, at most 60 characters, no slogans or flavour descriptions unless they tell products apart.
Also give: brand; size (e.g. "400g", "1.5L", "" if not visible); category: the best match from this list or "" if none fits: ${JSON.stringify(categories.slice(0, 30))}; barcode_digits: the digits under the barcode ONLY if a barcode is visible and every digit is clearly readable, else "".
If there is no product in the photo, name must be "".
Reply with JSON only: {"name": "...", "brand": "...", "size": "...", "category": "...", "barcode_digits": "..."}`;
}

function parse(res: unknown): Record<string, unknown> {
  const r = (res as { response?: unknown })?.response ?? res;
  if (r && typeof r === "object") return r as Record<string, unknown>;
  const text = String(r ?? "");
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return {};
  try { return JSON.parse(m[0]) as Record<string, unknown>; } catch { return {}; }
}

const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

export async function aiRead(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "Requests from other websites are not allowed" }, 403);
  if (rateLimited(request, 20, 60_000)) return json({ error: "Too many photos at once. Wait a minute." }, 429);
  if (!env.AI) return json({ error: "The photo reader isn't switched on for this website yet.", code: "off" }, 503);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "Server not configured" }, 500);

  let body: { image?: unknown; mode?: unknown; categories?: unknown };
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const image = typeof body.image === "string" ? body.image : "";
  const mode = body.mode === "digits" ? "digits" : "name";
  const categories = Array.isArray(body.categories) ? body.categories.filter((c): c is string => typeof c === "string").map((c) => clean(c, 40)) : [];
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 2_000_000)
    return json({ error: "The photo is missing or too big" }, 400);

  const denied = await checkQuota(request, env);
  if (denied) return denied;

  const run = env.AI.run as unknown as (model: string, input: unknown) => Promise<unknown>;
  const input = {
    messages: [
      { role: "system", content: "You read product packaging and barcodes accurately. You answer with JSON only." },
      { role: "user", content: [{ type: "text", text: prompt(mode, categories) }, { type: "image_url", image_url: { url: image } }] },
    ],
    max_tokens: 200,
    temperature: 0.1,
  };
  let out: Record<string, unknown> | null = null;
  let lastErr = "";
  for (const model of MODELS) {
    try { out = parse(await run.call(env.AI, model, input)); break; }
    catch (e) { lastErr = String((e as Error)?.message ?? e); }
  }
  if (!out) {
    const limit = /4006|neuron|daily|allocation|quota/i.test(lastErr);
    return json({ error: limit ? "The photo reader has reached today's free limit. Type or say the name instead." : "Couldn't read the photo. Try again, or type the name.", code: limit ? "limit" : "ai" }, 503);
  }
  const digits = clean(out.barcode_digits, 20).replace(/\D/g, "");
  const category = clean(out.category, 40);
  return json({
    name: mode === "name" ? clean(out.name, 80) : "",
    brand: clean(out.brand, 40),
    size: clean(out.size, 20),
    category: categories.find((c) => c.toLowerCase() === category.toLowerCase()) ?? "",
    barcode: validBarcode(digits) ? digits : "",
    digits_seen: digits,
  });
}
