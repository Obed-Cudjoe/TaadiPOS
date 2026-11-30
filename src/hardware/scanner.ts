import { useEffect, useRef } from "react";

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

type Detect = (video: HTMLVideoElement) => Promise<string | null>;
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorCtor {
  new (o: { formats: string[] }): { detect(src: CanvasImageSource): Promise<DetectedBarcode[]> };
  getSupportedFormats(): Promise<string[]>;
}
const NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

async function nativeDetector(): Promise<Detect | null> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!BD) return null;
  try {
    const supported = await BD.getSupportedFormats();
    if (!supported.includes("ean_13")) return null; // some desktop builds expose it with no formats
    const d = new BD({ formats: NATIVE_FORMATS.filter((f) => supported.includes(f)) });
    return async (video) => (await d.detect(video))[0]?.rawValue ?? null;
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
    let flip = false;
    return async (video: HTMLVideoElement) => {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return null;
      // Scale to at most 1280px wide: enough detail for EAN-13, fast on old laptops
      const scale = Math.min(1, 1280 / vw);
      const w = Math.round(vw * scale), h = Math.round(vh * scale);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      // Every other frame, read a mirror image too: people often hold items up to a selfie webcam backwards
      flip = !flip;
      ctx.setTransform(flip ? -1 : 1, 0, 0, 1, flip ? w : 0, 0);
      ctx.drawImage(video, 0, 0, w, h);
      const results = await readBarcodes(ctx.getImageData(0, 0, w, h), {
        formats: ["EANUPC", "Code128", "Code39", "ITF", "QRCode"],
        tryHarder: true,
        maxNumberOfSymbols: 1,
      });
      return results.find((r) => r.isValid && r.text)?.text ?? null;
    };
  })();
  wasmReady.catch(() => { wasmReady = null; });
  return wasmReady;
}

export interface CameraScan {
  stop: () => void;
  /** true when this is a selfie/laptop camera, so the preview should be mirrored like a mirror */
  mirrored: boolean;
  engine: "native" | "zxing";
  deviceId?: string;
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

export async function startCameraScan(
  video: HTMLVideoElement,
  onCode: (c: string) => void,
  opts: { deviceId?: string; onReady?: () => void } = {},
): Promise<CameraScan> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: opts.deviceId
      ? { deviceId: { exact: opts.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  let stopped = false;
  const stopStream = () => stream.getTracks().forEach((t) => t.stop());
  try {
    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings() ?? {};
    // Continuous autofocus helps phone cameras and some USB webcams (ignored where unsupported)
    try { await track?.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }); } catch { /* not supported */ }
    video.srcObject = stream;
    video.setAttribute("playsinline", "true");
    video.muted = true;
    await video.play();

    const detect = (await nativeDetector()) ?? (await wasmDetector());
    const engine: CameraScan["engine"] = wasmReady ? "zxing" : "native";
    opts.onReady?.();

    // The same barcode is counted again only after it has left the camera for over 1.2 s,
    // so holding an item still never adds it twice. Show the next one to add another.
    let lastCode = "";
    let lastSeen = 0;
    const tick = async () => {
      if (stopped) return;
      try {
        const c = await detect(video);
        const now = Date.now();
        if (c) {
          if (c !== lastCode || now - lastSeen > 1200) { lastCode = c; onCode(c); }
          lastSeen = now;
        }
      } catch { /* frame not ready */ }
      if (!stopped) setTimeout(tick, 120);
    };
    void tick();
    return {
      stop: () => { stopped = true; stopStream(); video.srcObject = null; },
      mirrored: settings.facingMode ? settings.facingMode === "user" : true, // laptops report no facingMode: they are front cameras
      engine,
      deviceId: settings.deviceId,
    };
  } catch (e) {
    stopped = true;
    stopStream();
    throw e;
  }
}
