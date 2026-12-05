import { useEffect, useState } from "react";
import { Camera, CheckCircle2, Hash } from "lucide-react";
import { validBarcode } from "../hardware/scanner";
import { readPhoto } from "../lib/ai";
import { speak } from "../lib/voice";
import { beep } from "../lib/sound";
import { CameraFrame, useCamera, type Camera as CameraCtl } from "./CameraView";
import { Button, Modal } from "./ui";

/**
 * Shown when the camera has been looking for a while without reading anything — usually a round tin or
 * bottle (the barcode bends away at the sides), a shine on the plastic, or a tiny barcode.
 * `active` = the camera is open and looking; `resetKey` changes every time something is read.
 */
export function useSlowScan(active: boolean, resetKey: unknown, after = 9000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!active) return;
    const t = setTimeout(() => setSlow(true), after);
    return () => clearTimeout(t);
  }, [active, resetKey, after]);
  return slow;
}

export function SlowScanHelp({ onNumbers }: { onNumbers: () => void }) {
  return (
    <div role="status" className="mt-3 rounded-2xl border-2 border-gold-400 bg-gold-50 p-3 text-sm text-navy-800">
      <div className="font-display text-base font-extrabold text-navy-900">Not reading?</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        <li><b>Round tin or bottle?</b> Turn it so the barcode faces the camera straight, not bending away.</li>
        <li>Hold it a little <b>further back</b> (a hand's length). Phones: tap 2× to zoom.</li>
        <li>Shiny? Tilt it a little so no light shines on the lines.</li>
      </ul>
      <button type="button" onClick={onNumbers} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-navy-900 px-3 py-2.5 font-bold text-white hover:bg-navy-800">
        <Hash className="size-4" /> Still not? Read the numbers instead
      </button>
    </div>
  );
}

/** Camera barcode scanner window (till, receive stock, product form). */
export function CameraModal({ onClose, onCode }: { onClose: () => void; onCode: (c: string) => void }) {
  const [last, setLast] = useState<{ code: string; at: number } | null>(null);
  const cam = useCamera({ onCode: (c) => { setLast({ code: c, at: Date.now() }); onCode(c); } });
  const [, rerender] = useState(0);
  useEffect(() => { if (!last) return; const t = setTimeout(() => rerender((n) => n + 1), 1600); return () => clearTimeout(t); }, [last]);
  const fresh = !!last && Date.now() - last.at < 1500;
  const [digitsOpen, setDigitsOpen] = useState(false);
  const slow = useSlowScan(cam.ready && !cam.err && !digitsOpen, last?.at);

  return (
    <Modal open onClose={onClose} title="Scan with camera" subtitle="Hold the barcode inside the gold box. Small barcode? Tap 2× or bring it closer to the middle.">
      {digitsOpen ? (
        <ReadDigits cam={cam} onCancel={() => setDigitsOpen(false)} onCode={(c) => { setDigitsOpen(false); setLast({ code: c, at: Date.now() }); onCode(c); }} />
      ) : (
        <CameraFrame cam={cam} box="barcode" ok={fresh}>
          {fresh && (
            <div className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-emerald-500 px-4 py-1.5 text-sm font-bold text-white shadow-lg">
              <CheckCircle2 className="mr-1 inline size-4" /> {last!.code}
            </div>
          )}
        </CameraFrame>
      )}
      {!digitsOpen && !cam.err && (
        <>
          {slow && <SlowScanHelp onNumbers={() => setDigitsOpen(true)} />}
          {!slow && <>
          <p className="mt-3 text-xs text-navy-400">
            Tips: bright light, hold still, tilt a little if light shines on it. Webcams can't focus very close, so for tiny barcodes hold the item
            about 20 cm away in the middle box. Round tin or bottle: turn the barcode to face you. Tap the picture to focus a phone camera. The camera stays open for the next item.
          </p>
          <Button className="mt-3 w-full" variant="soft" onClick={() => setDigitsOpen(true)}><Hash className="size-4" /> Barcode too small or bent? Read the numbers instead</Button>
          </>}
        </>
      )}
      <Button className="mt-2 w-full" variant="outline" onClick={onClose}>Done</Button>
    </Modal>
  );
}

/**
 * For barcodes too small or crumpled to scan: photograph the NUMBERS under the bars; the photo reader copies
 * them and the check digit proves they're right (a wrong digit is rejected, never saved).
 */
export function ReadDigits({ cam, onCode, onCancel }: { cam: CameraCtl; onCode: (c: string) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => { speak("Put the numbers under the barcode inside the small box, then press Read numbers."); }, []);
  const read = async () => {
    const img = cam.capture({ crop: { w: 0.62, h: 0.5 }, maxSide: 1400, quality: 0.9 });
    if (!img) return;
    setBusy(true); setMsg("");
    try {
      const r = await readPhoto(img, "digits");
      if (r.barcode) { beep("ok"); onCode(r.barcode); return; }
      setMsg(r.digits_seen ? `Read "${r.digits_seen}" but one number looks wrong. Hold it steadier and try again, or type it below.` : "Couldn't read the numbers. Bring them closer to the middle and try again, or type them below.");
      if (r.digits_seen) setTyped(r.digits_seen);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const typedOk = validBarcode(typed) && /^\d{8,13}$/.test(typed);
  return (
    <div>
      <CameraFrame cam={cam} box="digits" hint="Numbers under the barcode in the box" />
      <Button size="lg" className="mt-3 w-full" loading={busy} onClick={read}><Camera className="size-5" /> Read numbers</Button>
      {msg && <p className="mt-2 rounded-xl bg-gold-50 p-3 text-sm text-gold-700">{msg}</p>}
      <div className="mt-3 flex gap-2">
        <input aria-label="Barcode numbers" inputMode="numeric" className="input font-mono text-lg tracking-wider" placeholder="Or type the numbers" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").slice(0, 13))} />
        <Button disabled={!typedOk} onClick={() => onCode(typed)}>Use</Button>
      </div>
      {typed.length >= 8 && !typedOk && <p className="mt-1 text-xs text-coral-600">Those numbers don't add up (check digit). Look again.</p>}
      <button type="button" onClick={onCancel} className="mt-2 text-sm font-semibold text-sea-700 hover:underline">← Back to scanning</button>
    </div>
  );
}

