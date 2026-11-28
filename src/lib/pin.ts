/** Staff PINs are stored as sha256(shopId:pin) so the raw PIN is never saved anywhere. */
export async function hashPin(shopId: string, pin: string): Promise<string> {
  const data = new TextEncoder().encode(`${shopId}:${pin}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
