import { useEffect, useRef } from "react";
import { curvedLook, toGrey, toRGBA } from "./curved";

/**
 * AliExpress USB / Bluetooth / 2.4G barcode scanners act like a keyboard ("HID mode"):
 * they "type" the barcode very fast and press Enter. We detect that pattern anywhere on
 * the page (when the cashier is NOT typing in a form field) and fire onScan(code).
 *
 * Tip: set the scanner to "Enter suffix" mode (default on almost all of them).
 */
export function useBarcodeScanner(onScan: (code: string) => void, enabled = true) {
  const buf = useRef<{ chars: string; last: number; start: number }>({ chars: "", last: 0, start: 0 });
  const cb = useRef(onScan);
  cb.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const editable = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if (editable && !t!.dataset.scanTarget) return; // let forms receive normal typing
      if (editable) return; // inputs marked as scan targets handle Enter themselves
      const now = performance.now();
      const b = buf.current;
      if (now - b.last > 80) { b.chars = ""; b.start = now; } // too slow = human typing, restart
      b.last = now;
      if (e.key === "Enter") {
        const code = b.chars;
        const fast = code.length >= 4 && (now - b.start) / code.length < 50;
        b.chars = "";
        if (fast) { e.preventDefault(); cb.current(code); }
        return;
      }
      if (e.key.length === 1) b.chars += e.key;
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [enabled]);
}

/**
 * CAMERA SCANNING — works with a phone camera, a laptop webcam, or a USB webcam.
 * • Android Chrome: uses the phone's built-in barcode reader (fast, no download).
 * • Laptops, iPhones, Windows, etc.: uses ZXing (zxing-cpp compiled to WebAssembly), bundled
 *   with TaadiPOS and cached for offline use. It loads only when the camera is opened.
 * Needs HTTPS (the live site) or localhost.
 */
export const cameraScanSupported = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function";

/** EAN-8 / UPC-A / EAN-13 have a check digit: a misread (common on tiny or blurry barcodes) fails it. */
export function validBarcode(code: string): boolean {
  const c = code.trim();
  if (!/^\d+$/.test(c) || ![8, 12, 13].includes(c.length)) return c.length >= 4;
  const d = c.split("").map(Number);
  const check = d.pop()!;
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * Small barcodes: a 1280-wide picture of the whole scene leaves a tiny barcode only a few pixels per bar.
 * So each frame we look in turn at (a) the whole picture, (b) the gold box area enlarged, and (c) the
 * very middle enlarged even more. Whichever reads first wins.
 */
/**
 * One look at the picture. Tested on blurred test barcodes: what makes tiny barcodes readable is
 * SHARPENING the middle of the picture (bars only 1 pixel wide still read); enlarging alone does not.
 *  w,h      part of the picture (from the middle) to look at
 *  width    resize that part toward this many pixels wide (never more than maxUp ×)
 *  sharpen  0 = as is, 1–3 = how strongly to sharpen
 */
interface Pass { w: number; h: number; width: number; maxUp: number; sharpen: number; mirror?: boolean; curve?: { deg: number; lying: boolean } }
const PASSES: Pass[] = [
  { w: 1, h: 1, width: 1280, maxUp: 1, sharpen: 0 },          // whole picture: normal barcodes, fast
  { w: 0.3, h: 0.22, width: 1152, maxUp: 3, sharpen: 3 },      // centre spot, 2× + sharpened: tiny barcodes
  { w: 0.46, h: 0.34, width: 1760, maxUp: 3, sharpen: 3 },     // middle, 2× + sharpened
  { w: 0.72, h: 0.5, width: 1380, maxUp: 1.5, sharpen: 3 },    // gold box, sharpened: small barcodes
  { w: 1, h: 1, width: 1280, maxUp: 1, sharpen: 0, mirror: true }, // some webcams send a mirror image
  { w: 0.46, h: 0.34, width: 1320, maxUp: 2.5, sharpen: 3 },   // middle, 1.5× + sharpened
  { w: 0.3, h: 0.22, width: 1728, maxUp: 4, sharpen: 4 },      // centre spot, 3× + sharpened hard
  // Round tins and bottles: "unroll" the curved barcode (see curved.ts). Standing up, then lying down.
  { w: 0.8, h: 0.5, width: 0, maxUp: 1, sharpen: 2, curve: { deg: 50, lying: false } },
  { w: 0.5, h: 0.9, width: 0, maxUp: 1, sharpen: 2, curve: { deg: 50, lying: true } },
  { w: 0.8, h: 0.5, width: 0, maxUp: 1, sharpen: 2, curve: { deg: 65, lying: false } },
  { w: 0.5, h: 0.9, width: 0, maxUp: 1, sharpen: 2, curve: { deg: 65, lying: true } },
];
// Mix the round-tin looks in between the others, so neither kind waits long for its turn
const ORDER = [0, 1, 7, 2, 3, 8, 4, 5, 9, 6, 10];

/** Grey + unsharp mask (Gaussian blur, radius 3). Makes soft, thin bars crisp again. In place. */
function sharpenGrey(d: Uint8ClampedArray, w: number, h: number, amount: number) {
  const n = w * h, g = new Float32Array(n), t = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j]! + 0.587 * d[j + 1]! + 0.114 * d[j + 2]!;
  const k = [0.0702, 0.1311, 0.1907, 0.2161, 0.1907, 0.1311, 0.0702];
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
      const o = g[y * w + x]!, v = o + amount * (o - s), j = (y * w + x) * 4;
      d[j] = d[j + 1] = d[j + 2] = v; // Uint8ClampedArray clamps to 0–255
    }
  }
}

type Detect = (video: HTMLVideoElement, pass: Pass) => Promise<string | null>;
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorCtor {
  new (o: { formats: string[] }): { detect(src: CanvasImageSource): Promise<DetectedBarcode[]> };
  getSupportedFormats(): Promise<string[]>;
}
const NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

/** Draws one pass (crop + enlarge) of the current video frame onto the canvas. */
function drawPass(video: HTMLVideoElement, pass: Pass, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): boolean {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return false;
  const sw = Math.round(vw * pass.w), sh = Math.round(vh * pass.h);
  const sx = Math.round((vw - sw) / 2), sy = Math.round((vh - sh) / 2);
  if (pass.curve) {
    // Round tin: take the middle of the picture pixel for pixel, unroll it, sharpen it
    if (canvas.width !== sw || canvas.height !== sh) { canvas.width = sw; canvas.height = sh; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
    const u = curvedLook(toGrey(ctx.getImageData(0, 0, sw, sh).data, sw, sh), pass.curve.deg, pass.curve.lying);
    if (!u) return false; // nothing barcode-like in the middle
    canvas.width = u.w; canvas.height = u.h;
    ctx.putImageData(new ImageData(toRGBA(u), u.w, u.h), 0, 0);
    return true;
  }
  let scale = Math.min(pass.maxUp, pass.width / sw);
  if (Math.abs(scale - 1) < 0.15) scale = 1; // resizing by a tiny amount only blurs: keep pixels 1:1
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(pass.mirror ? -1 : 1, 0, 0, 1, pass.mirror ? w : 0, 0);
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
  if (pass.sharpen) {
    const img = ctx.getImageData(0, 0, w, h);
    sharpenGrey(img.data, w, h, pass.sharpen);
    ctx.putImageData(img, 0, 0);
  }
  return true;
}

async function nativeDetector(): Promise<Detect | null> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!BD) return null;
  try {
    const supported = await BD.getSupportedFormats();
    if (!supported.includes("ean_13")) return null; // some desktop builds expose it with no formats
    const d = new BD({ formats: NATIVE_FORMATS.filter((f) => supported.includes(f)) });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    return async (video, pass) => {
      const full = pass.w === 1 && !pass.mirror && !pass.sharpen && pass.maxUp === 1;
      if (!full && !drawPass(video, pass, canvas, ctx)) return null;
      const found = await d.detect(full ? video : canvas);
      return found.map((x) => x.rawValue).find((v) => v && validBarcode(v)) ?? null;
    };
  } catch { return null; }
}

let wasmReady: Promise<Detect> | null = null;
function wasmDetector(): Promise<Detect> {
  wasmReady ??= (async () => {
    const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([
      import("zxing-wasm/reader"),
      import("zxing-wasm/reader/zxing_reader.wasm?url"),
    ]);
    await prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) },
      fireImmediately: true,
    });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    return async (video: HTMLVideoElement, pass: Pass) => {
      if (!drawPass(video, pass, canvas, ctx)) return null;
      const results = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
        formats: ["EANUPC", "Code128", "Code39", "ITF", "QRCode"],
        tryHarder: true,
        tryRotate: true,
        tryDownscale: pass.w === 1,
        maxNumberOfSymbols: 1,
      });
      return results.find((r) => r.isValid && r.text && validBarcode(r.text))?.text ?? null;
    };
  })();
  wasmReady.catch(() => { wasmReady = null; });
  return wasmReady;
}

export interface CameraScan {
  stop: () => void;
  /** The live picture, so any number of screens can show it */
  stream: MediaStream;
  /** true when this is a selfie/laptop camera, so the preview should be mirrored like a mirror */
  mirrored: boolean;
  engine: "native" | "zxing";
  deviceId?: string;
  /** Phone cameras (and some webcams) can zoom. null = not supported. */
  zoom: { min: number; max: number; value: number } | null;
  setZoom: (z: number) => Promise<void>;
  /** Phone flashlight. */
  torch: boolean;
  setTorch: (on: boolean) => Promise<void>;
  /** Ask the camera to focus again (tap on the picture). */
  refocus: () => Promise<void>;
}

export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "The camera is blocked. Click the camera icon in the address bar, choose Allow, then open the scanner again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device.";
  if (name === "NotReadableError") return "Another app (Zoom, WhatsApp, Camera) is using the camera. Close it and try again.";
  return (e as Error)?.message || String(e);
}

export async function listCameras(): Promise<MediaDeviceInfo[]> {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput"); } catch { return []; }
}

type Caps = MediaTrackCapabilities & { zoom?: { min: number; max: number; step?: number }; torch?: boolean; focusMode?: string[] };

/**
 * Opens the camera and (unless `paused()` says otherwise) reads barcodes continuously.
 * `paused` lets a screen keep the camera open while it isn't looking for barcodes (e.g. "show me the name").
 */
export async function startCameraScan(
  video: HTMLVideoElement,
  onCode: (c: string) => void,
  opts: { deviceId?: string; onReady?: () => void; paused?: () => boolean } = {},
): Promise<CameraScan> {
  // Full HD where the camera has it: twice the detail of 720p for small barcodes
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: opts.deviceId ? { deviceId: { exact: opts.deviceId }, ...size } : { facingMode: { ideal: "environment" }, ...size },
  });
  let stopped = false;
  const stopStream = () => stream.getTracks().forEach((t) => t.stop());
  try {
    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings() ?? {};
    const caps: Caps = (track && typeof track.getCapabilities === "function" ? track.getCapabilities() : {}) as Caps;
    const apply = async (c: Record<string, unknown>) => { try { await track?.applyConstraints({ advanced: [c as MediaTrackConstraintSet] }); } catch { /* not supported */ } };
    // Continuous autofocus helps phone cameras and some USB webcams (ignored where unsupported)
    if (!caps.focusMode || caps.focusMode.includes("continuous")) await apply({ focusMode: "continuous" });
    const isPhone = settings.facingMode === "environment";
    let zoom: CameraScan["zoom"] = null;
    if (caps.zoom && caps.zoom.max > caps.zoom.min) {
      // Phones: start at 2× so small barcodes fill the box without holding the phone too close (blurry)
      const start = isPhone ? Math.min(2, caps.zoom.max) : caps.zoom.min;
      if (start !== caps.zoom.min) await apply({ zoom: start });
      zoom = { min: caps.zoom.min, max: Math.min(caps.zoom.max, 8), value: (track?.getSettings() as { zoom?: number }).zoom ?? start };
    }
    video.srcObject = stream;
    video.setAttribute("playsinline", "true");
    video.muted = true;
    await video.play();

    const detect = (await nativeDetector()) ?? (await wasmDetector());
    const engine: CameraScan["engine"] = wasmReady ? "zxing" : "native";
    opts.onReady?.();

    // The same barcode is counted again only after it has left the camera for over 2 s,
    // so holding an item still never adds it twice. Show the next one to add another.
    let lastCode = "";
    let lastSeen = 0;
    let n = 0;
    // Sharpened looks at tiny barcodes can (rarely) misread one as a different, still "valid" number.
    // So a code found that way only counts once two different looks agree within 3 s and nothing else
    // was seen in between. Codes read from the plain picture count at once (as before).
    let votes: { code: string; pass: number; t: number }[] = [];
    const tick = async () => {
      if (stopped) return;
      if (!opts.paused?.()) {
        try {
          const i = ORDER[n++ % ORDER.length]!;
          const pass = PASSES[i]!;
          let c = await detect(video, pass);
          const now = Date.now();
          votes = votes.filter((v) => now - v.t < 3000);
          if (c && pass.sharpen) {
            votes.push({ code: c, pass: i, t: now });
            const same = new Set(votes.filter((v) => v.code === c).map((v) => v.pass));
            const conflict = votes.some((v) => v.code !== c);
            if (conflict) { votes = votes.filter((v) => v.code === c && v.t === now); c = null; }
            else if (same.size < 2 && !(c === lastCode && now - lastSeen < 2000)) c = null;
          }
          if (c) {
            if (c !== lastCode || now - lastSeen > 2000) { lastCode = c; onCode(c); votes = []; }
            lastSeen = now;
          }
        } catch { /* frame not ready */ }
      }
      if (!stopped) setTimeout(tick, 90);
    };
    void tick();
    return {
      stop: () => { stopped = true; stopStream(); video.srcObject = null; },
      stream,
      mirrored: settings.facingMode ? settings.facingMode === "user" : true, // laptops report no facingMode: they are front cameras
      engine,
      deviceId: settings.deviceId,
      zoom,
      setZoom: async (z) => { await apply({ zoom: z }); },
      torch: !!caps.torch,
      setTorch: async (on) => { await apply({ torch: on }); },
      refocus: async () => {
        if (caps.focusMode?.includes("single-shot")) { await apply({ focusMode: "single-shot" }); setTimeout(() => void apply({ focusMode: "continuous" }), 1500); }
      },
    };
  } catch (e) {
    stopped = true;
    stopStream();
    throw e;
  }
}

/**
 * A still photo from the camera, as a JPEG data URL, for the AI reader.
 * `crop` = middle part only (e.g. the numbers under a small barcode), at full camera detail.
 */
export function captureFrame(video: HTMLVideoElement, opts: { crop?: { w: number; h: number }; maxSide?: number; quality?: number } = {}): string | null {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const cw = opts.crop?.w ?? 1, ch = opts.crop?.h ?? 1;
  const sw = Math.round(vw * cw), sh = Math.round(vh * ch);
  const scale = Math.min(1, (opts.maxSide ?? 1280) / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(video, Math.round((vw - sw) / 2), Math.round((vh - sh) / 2), sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", opts.quality ?? 0.85);
}
