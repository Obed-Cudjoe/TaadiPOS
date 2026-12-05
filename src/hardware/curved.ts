/**
 * Barcodes on ROUND things (tins, bottles, tubes).
 *
 * On a round tin the barcode wraps around the side, so the camera sees the middle bars at full width
 * and the bars near the edges squashed thin. Normal readers expect every bar to be its true width, so
 * they fail. Here we "unroll" the tin: find the barcode, assume it wraps a certain angle round the tin,
 * and stretch the squashed sides back out (an arcsine stretch) so it looks like a flat label again.
 *
 * We don't know how round the tin is, so the scanner tries a couple of wrap angles in turn
 * (50° and 65° from the middle of the barcode to its edge cover most tins, bottles and tubes).
 * Tested on made-up pictures of curved barcodes: no wrong numbers, and a lot more reads at strong curves.
 *
 * Everything here works on a grey picture (one number per pixel), so it is easy to test on its own.
 */

/** Grey picture: one brightness value (0–255) per pixel, row by row. */
export interface Grey { g: Float32Array; w: number; h: number }

export function toGrey(d: Uint8ClampedArray, w: number, h: number): Grey {
  const n = w * h, g = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j]! + 0.587 * d[j + 1]! + 0.114 * d[j + 2]!;
  return { g, w, h };
}

/** Swap rows and columns: lets the same code handle a tin lying on its side. */
export function transpose({ g, w, h }: Grey): Grey {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const r = y * w; for (let x = 0; x < w; x++) o[x * h + y] = g[r + x]!; }
  return { g: o, w: h, h: w };
}

/**
 * Where does the barcode start and end (left–right)? Bars make lots of sharp light/dark changes,
 * so we add up strong changes in each column of the middle band, find the busiest place near the
 * middle, and grow out from it until the changes stop. Returns null if nothing barcode-like is there.
 */
export function barcodeExtent({ g, w, h }: Grey, band = 0.4): [number, number] | null {
  const sy = Math.round(h * (0.5 - band / 2)), ey = Math.round(h * (0.5 + band / 2)), e = new Float32Array(w);
  for (let y = sy; y < ey; y += 2) {
    const r = y * w;
    for (let x = 2; x < w; x++) { const d = Math.abs(g[r + x]! - g[r + x - 2]!); if (d > 14) e[x]! += d; }
  }
  const win = Math.max(8, Math.round(w / 120)), sm = new Float32Array(w);
  let acc = 0;
  for (let x = 0; x < w; x++) { acc += e[x]!; if (x >= win) acc -= e[x - win]!; sm[x] = acc / win; }
  let best = 0, bx = w >> 1;
  for (let x = Math.round(w * 0.3); x < w * 0.7; x++) if (sm[x]! > best) { best = sm[x]!; bx = x; }
  if (best <= 0) return null;
  const th = best * 0.12;
  let l = bx, r = bx, gap = 0;
  for (let x = bx; x > 0; x--) { if (sm[x]! > th) { l = x; gap = 0; } else if (++gap > win * 2) break; }
  gap = 0;
  for (let x = bx; x < w; x++) { if (sm[x]! > th) { r = x; gap = 0; } else if (++gap > win * 2) break; }
  l -= win / 2; r -= win / 2;
  return r - l >= 40 ? [l, r] : null;
}

/**
 * Unroll the barcode, assuming it wraps `deg` degrees round the tin from its middle to its edge.
 * Columns of the output are evenly spaced round the tin, so squashed edge bars come out full width.
 */
export function unrollCylinder(src: Grey, deg: number): Grey | null {
  const ext = barcodeExtent(src);
  if (!ext) return null;
  const { g, w, h } = src;
  const [l, r] = ext, hw = (r - l) / 2, cx = (l + r) / 2;
  const a = (deg * Math.PI) / 180;
  const R = hw / Math.sin(a);                                    // tin radius on screen, in pixels
  const amax = Math.min((Math.PI / 2) * 0.97, a * 1.25 + 0.05);  // a bit past the bars: keep the white margins
  const ow = Math.min(4096, Math.round(2 * R * amax));
  const o = new Float32Array(ow * h);
  for (let x = 0; x < ow; x++) {
    const phi = ((x + 0.5) / ow * 2 - 1) * amax;
    const fx = cx + R * Math.sin(phi) - 0.5, x0 = Math.floor(fx), t = fx - x0;
    const xa = x0 < 0 ? 0 : x0 >= w ? w - 1 : x0, xb = x0 + 1 < 0 ? 0 : x0 + 1 >= w ? w - 1 : x0 + 1;
    for (let y = 0; y < h; y++) { const rr = y * w; o[y * ow + x] = g[rr + xa]! * (1 - t) + g[rr + xb]! * t; }
  }
  return { g: o, w: ow, h };
}

/** Unsharp mask (Gaussian, radius 3). Makes soft, thin bars crisp. Returns a new picture. */
export function sharpen({ g, w, h }: Grey, amount: number): Grey {
  if (!amount) return { g, w, h };
  const k = [0.0702, 0.1311, 0.1907, 0.2161, 0.1907, 0.1311, 0.0702];
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -3; i <= 3; i++) { const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i; s += g[r + xx]! * k[i + 3]!; }
      t[r + x] = s;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -3; i <= 3; i++) { const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i; s += t[yy * w + x]! * k[i + 3]!; }
      const v = g[y * w + x]!;
      o[y * w + x] = v + amount * (v - s);
    }
  }
  return { g: o, w, h };
}

/**
 * Even out the brightness: the darkest bars become dark grey and the white paper light grey (not pure
 * black/white), so sharpening afterwards has room to work instead of "burning out". Cameras differ a lot
 * in how bright/contrasty they make the picture; this makes them all look alike to the reader.
 */
export function evenOut({ g, w, h }: Grey, lo = 40, hi = 215): Grey {
  const hist = new Uint32Array(256);
  const sy = Math.round(h * 0.3), ey = Math.round(h * 0.7);   // the middle band, where the barcode is
  for (let y = sy; y < ey; y += 2) for (let x = 0, r = y * w; x < w; x += 2) hist[Math.max(0, Math.min(255, g[r + x]! | 0))]!++;
  let total = 0; for (let i = 0; i < 256; i++) total += hist[i]!;
  const pick = (f: number) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]!; if (acc >= total * f) return i; } return 255; };
  const dark = pick(0.02), light = pick(0.98);
  if (light - dark < 30) return { g, w, h };                    // flat picture: nothing to stretch
  const k = (hi - lo) / (light - dark), o = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) o[i] = lo + (g[i]! - dark) * k;
  return { g: o, w, h };
}

/** Grey picture → RGBA pixels for a canvas / barcode reader. */
export function toRGBA({ g, w, h }: Grey): Uint8ClampedArray<ArrayBuffer> {
  const d = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  for (let i = 0, j = 0; i < w * h; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = g[i]!; d[j + 3] = 255; }
  return d;
}

/**
 * The whole "round tin" look: crop picture → (turn if the tin is lying down) → unroll → sharpen.
 * `lying` = the tin lies on its side, so the curve runs up–down instead of left–right.
 */
export function curvedLook(src: Grey, deg: number, lying: boolean): Grey | null {
  const u = unrollCylinder(lying ? transpose(src) : src, deg);
  return u ? sharpen(evenOut(u), 2) : null;
}
