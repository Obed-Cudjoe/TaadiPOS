/** Creates a valid in-store EAN-13 (prefix 2…, reserved for shop-internal codes) for loose items. */
export function makeEan13() {
  const d = ("2" + String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 1000)).padStart(3, "0")).split("").map(Number);
  const sum = d.reduce((a, n, i) => a + n * (i % 2 ? 3 : 1), 0);
  return d.join("") + ((10 - (sum % 10)) % 10);
}
