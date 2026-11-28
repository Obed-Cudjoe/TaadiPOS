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

/** Camera scanning (Chrome on Android) for shops without a scanner yet. */
export const cameraScanSupported = () => typeof window !== "undefined" && "BarcodeDetector" in window;

interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<DetectedBarcode[]> }

export async function startCameraScan(video: HTMLVideoElement, onCode: (c: string) => void): Promise<() => void> {
  const Detector = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
  const detector = new Detector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  video.srcObject = stream;
  await video.play();
  let stop = false;
  let lastCode = "";
  let lastAt = 0;
  const tick = async () => {
    if (stop) return;
    try {
      const codes = await detector.detect(video);
      const c = codes[0]?.rawValue;
      if (c && (c !== lastCode || Date.now() - lastAt > 2000)) { lastCode = c; lastAt = Date.now(); onCode(c); }
    } catch { /* frame not ready */ }
    setTimeout(tick, 180);
  };
  void tick();
  return () => { stop = true; stream.getTracks().forEach((t) => t.stop()); };
}
