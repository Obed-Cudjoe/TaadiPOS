import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { ArrowLeft, Camera as CameraIcon, Check, CheckCircle2, Hash, Loader2, Mic, PackagePlus, RotateCcw, Tag, Volume2, VolumeX } from "lucide-react";
import { db, type Product } from "../db/db";
import { saveProduct } from "../db/actions";
import { useSession } from "../lib/session";
import { cedi } from "../lib/format";
import { readPhoto, type AiReading } from "../lib/ai";
import { canListen, listen, setVoiceOn, speak, tidySpokenName, voiceOn } from "../lib/voice";
import { makeEan13 } from "../lib/barcode";
import { beep } from "../lib/sound";
import { CameraFrame, useCamera, type Camera } from "./CameraView";
import { ReadDigits, SlowScanHelp, useSlowScan } from "./CameraScanModal";
import { Button, Modal, useToast } from "./ui";

/**
 * ADD WITH CAMERA — made for shop owners who don't like typing.
 *   1. Show the product NAME to the camera → TaadiPOS reads it and writes it (or say it / type it)
 *   2. Show the BARCODE → scanned automatically (tiny barcode? read the numbers, or "no barcode")
 *   3. Type the PRICE and how many you have → Save. Then "Add another".
 * Every step is also spoken out loud (speaker button to switch off).
 */
type Step = "name" | "barcode" | "price" | "done";

export function AddByCamera({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <Wizard onClose={onClose} />;
}

function Wizard({ onClose }: { onClose: () => void }) {
  const { shop, staff } = useSession();
  const toast = useToast();
  const categories = useLiveQuery(() => db.categories.orderBy("sort").filter((c) => !c.deleted).toArray(), []) ?? [];
  const [step, setStep] = useState<Step>("name");
  const [name, setName] = useState("");
  const [barcode, setBarcode] = useState("");
  const [seenBarcode, setSeenBarcode] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [qty, setQty] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Product | null>(null);
  const [voice, setVoice] = useState(voiceOn());
  const [count, setCount] = useState(0);

  useEffect(() => () => { try { speechSynthesis.cancel(); } catch { /* none */ } }, []);
  useEffect(() => {
    if (step === "price") speak("Now type the selling price, and how many you have.");
    if (step === "done") speak("Saved. Well done.");
  }, [step]);

  const restart = () => {
    setName(""); setBarcode(""); setSeenBarcode(""); setPrice(""); setCost(""); setQty(""); setSaved(null); setStep("name");
  };
  const save = async () => {
    if (!shop) return;
    setSaving(true);
    try {
      const p = await saveProduct({ shop_id: shop.id, name, barcode: barcode || null, category_id: categoryId || null, price: Number(price), cost: Number(cost || 0), low_stock: 5, unit: "pc", active: true },
        Number(qty || 0), staff?.name ?? "", staff ? { id: staff.id, name: staff.name } : undefined);
      beep("ok"); setSaved(p); setCount((n) => n + 1); setStep("done");
    } catch (e) { toast((e as Error).message, "error"); } finally { setSaving(false); }
  };

  const steps: { k: Step; label: string }[] = [{ k: "name", label: "Name" }, { k: "barcode", label: "Barcode" }, { k: "price", label: "Price" }];
  const idx = step === "done" ? 3 : steps.findIndex((s) => s.k === step);

  return (
    <Modal open onClose={onClose} size="lg" title="Add product with camera" subtitle={count ? `${count} product(s) added` : "Name → Barcode → Price"}>
      <div className="mb-4 flex items-center gap-2">
        {steps.map((s, i) => (
          <div key={s.k} className="flex flex-1 items-center gap-2">
            <span className={clsx("grid size-9 shrink-0 place-items-center rounded-full text-sm font-extrabold", i < idx ? "bg-emerald-500 text-white" : i === idx ? "bg-navy-900 text-white" : "bg-navy-100 text-navy-400")}>{i < idx ? <Check className="size-5" /> : i + 1}</span>
            <span className={clsx("text-sm font-bold", i === idx ? "text-navy-900" : "text-navy-400")}>{s.label}</span>
            {i < 2 && <span className="h-0.5 flex-1 rounded bg-navy-100" />}
          </div>
        ))}
        <button type="button" aria-label={voice ? "Voice off" : "Voice on"} onClick={() => { setVoiceOn(!voice); setVoice(!voice); }} className={clsx("grid size-10 shrink-0 place-items-center rounded-full", voice ? "bg-sea-50 text-sea-700" : "bg-navy-50 text-navy-400")}>
          {voice ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
        </button>
      </div>

      {(step === "name" || step === "barcode") && (
        <CamSteps step={step} name={name} seenBarcode={seenBarcode} categories={categories.map((c) => c.name)}
          onName={(n, r) => {
            setName(n);
            if (r?.barcode) setSeenBarcode(r.barcode);
            const c = r?.category ? categories.find((x) => x.name === r.category) : undefined;
            if (c) setCategoryId(c.id);
            setStep("barcode");
          }}
          onBarcode={(b) => { setBarcode(b); setStep("price"); }}
          onBack={() => setStep("name")} />
      )}

      {step === "price" && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-navy-50 p-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-white text-sea-600"><Tag className="size-6" /></span>
            <div className="min-w-0 flex-1">
              <input aria-label="Product name" className="w-full bg-transparent font-display text-xl font-extrabold text-navy-900 focus:outline-none" value={name} onChange={(e) => setName(e.target.value)} />
              <div className="font-mono text-sm text-navy-500">{barcode || "no barcode"}</div>
            </div>
            <button type="button" onClick={() => setStep("barcode")} className="text-xs font-semibold text-sea-700 hover:underline">Change</button>
          </div>
          <BigMoney label="Selling price (GH₵)" value={price} onChange={setPrice} autoFocus />
          <div className="grid gap-4 sm:grid-cols-2">
            <BigMoney label="How many do you have now?" value={qty} onChange={setQty} placeholder="0" money={false} />
            <BigMoney label="What you paid for one (optional)" value={cost} onChange={setCost} placeholder="0.00" />
          </div>
          {categories.length > 0 && (
            <div>
              <span className="label">Group (optional)</span>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <button type="button" key={c.id} onClick={() => setCategoryId(categoryId === c.id ? "" : c.id)}
                    className={clsx("rounded-full px-4 py-2 text-sm font-bold ring-2 transition", categoryId === c.id ? "text-white" : "bg-white text-navy-700 ring-navy-100")}
                    style={categoryId === c.id ? { background: c.color, boxShadow: `0 0 0 2px ${c.color}` } : undefined}>{c.name}</button>
                ))}
              </div>
            </div>
          )}
          <Button size="lg" className="w-full" loading={saving} disabled={!name.trim() || !(Number(price) > 0)} onClick={save}><CheckCircle2 className="size-6" /> Save product</Button>
          {!(Number(price) > 0) && <p className="text-center text-sm text-navy-400">Type the selling price to save.</p>}
        </div>
      )}

      {step === "done" && saved && (
        <div className="py-4 text-center">
          <div className="mx-auto grid size-20 place-items-center rounded-full bg-emerald-50 animate-pop"><CheckCircle2 className="size-12 text-emerald-500" /></div>
          <h3 className="mt-3 font-display text-2xl font-extrabold">Saved!</h3>
          <p className="mt-1 text-lg font-semibold text-navy-700">{saved.name}</p>
          <p className="text-navy-500">{cedi(saved.price)}{Number(qty) > 0 ? ` · ${qty} in stock` : ""}{saved.barcode ? ` · ${saved.barcode}` : ""}</p>
          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            <Button size="lg" variant="gold" onClick={restart}><PackagePlus className="size-5" /> Add another product</Button>
            <Button size="lg" variant="outline" onClick={onClose}>I'm finished</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function BigMoney({ label, value, onChange, placeholder = "0.00", money = true, autoFocus }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; money?: boolean; autoFocus?: boolean }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="relative">
        {money && <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold text-navy-400">GH₵</span>}
        <input aria-label={label} inputMode="decimal" autoFocus={autoFocus} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
          className={clsx("input h-16 font-display text-3xl font-extrabold tabular", money && "pl-16")} />
      </div>
    </label>
  );
}

/** Camera steps 1 + 2 share ONE open camera (no restart between them). */
function CamSteps({ step, name, seenBarcode, categories, onName, onBarcode, onBack }: {
  step: "name" | "barcode"; name: string; seenBarcode: string; categories: string[];
  onName: (n: string, r?: AiReading) => void; onBarcode: (b: string) => void; onBack: () => void;
}) {
  const [found, setFound] = useState<{ code: string; dup?: Product } | null>(null);
  const [digits, setDigits] = useState(false);
  const handled = useRef(false);
  const accept = async (code: string) => {
    if (handled.current) return;
    handled.current = true;
    const dup = await db.products.where("barcode").equals(code).first();
    beep(dup ? "error" : "ok");
    setFound({ code, dup });
    if (dup) { speak(`This barcode is already saved as ${dup.name}.`); handled.current = false; return; }
    speak("Got the barcode.");
    setTimeout(() => onBarcode(code), 900);
  };
  const cam = useCamera({ onCode: step === "barcode" && !found ? (c) => void accept(c) : undefined, paused: step !== "barcode" || !!found || digits });
  const slow = useSlowScan(step === "barcode" && cam.ready && !cam.err && !found && !digits, found);
  useEffect(() => { if (slow) speak("Not reading? If it is a round tin or bottle, turn the barcode to face the camera."); }, [slow]);
  useEffect(() => {
    handled.current = false; setFound(null); setDigits(false);
    if (step === "barcode") speak("Now show me the barcode. The black lines.");
  }, [step]);

  if (step === "name") return <NameReader cam={cam} categories={categories} initial={name} onName={onName} />;

  if (digits) return <ReadDigits cam={cam} onCancel={() => setDigits(false)} onCode={(c) => { setDigits(false); void accept(c); }} />;
  return (
    <div>
      <div className="mb-3 rounded-2xl bg-sea-50 p-3 text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-sea-700">Step 2</div>
        <div className="font-display text-xl font-extrabold text-navy-900">Show the BARCODE (black lines)</div>
        <div className="truncate text-sm text-navy-500">for {name}</div>
      </div>
      <CameraFrame cam={cam} box="barcode" ok={!!found && !found.dup} hint={found ? undefined : "Barcode inside the box"}>
        {found && (
          <div className={clsx("absolute inset-x-3 bottom-3 rounded-2xl p-3 text-center text-sm font-bold text-white shadow-lg", found.dup ? "bg-coral-600" : "bg-emerald-500")}>
            {found.dup ? <>Already saved as "{found.dup.name}" ({cedi(found.dup.price)}). Show a different product's barcode.</> : <><CheckCircle2 className="mr-1 inline size-4" /> {found.code}</>}
          </div>
        )}
      </CameraFrame>
      {slow && <SlowScanHelp onNumbers={() => setDigits(true)} />}
      {found?.dup && <Button className="mt-3 w-full" variant="outline" onClick={() => { setFound(null); handled.current = false; }}><RotateCcw className="size-4" /> Scan again</Button>}
      {seenBarcode && !found && (
        <Button className="mt-3 w-full" variant="soft" onClick={() => void accept(seenBarcode)}><Check className="size-4" /> Use barcode {seenBarcode} (seen on the photo)</Button>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Button variant="outline" onClick={() => setDigits(true)}><Hash className="size-4" /> Small or bent? Read the numbers</Button>
        <Button variant="outline" onClick={() => { speak("Okay. I made a barcode you can print."); onBarcode(makeEan13()); }}>No barcode on it</Button>
      </div>
      <button type="button" onClick={onBack} className="mt-3 flex items-center gap-1 text-sm font-semibold text-sea-700 hover:underline"><ArrowLeft className="size-4" /> Back to the name</button>
    </div>
  );
}

/** Step 1: photo of the product → name (AI), or say it, or type it. Also used alone from the product form. */
export function NameReader({ cam, categories, initial = "", onName, submitLabel = "Yes, next" }: {
  cam: Camera; categories: string[]; initial?: string; onName: (n: string, r?: AiReading) => void; submitLabel?: string;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState<{ stop: () => void } | null>(null);
  const [text, setText] = useState(initial);
  const [reading, setReading] = useState<AiReading | undefined>();
  const [msg, setMsg] = useState("");
  useEffect(() => { if (!initial) speak("Show me the name of the product, then press Take photo."); }, [initial]);

  const take = async () => {
    const img = cam.capture({ maxSide: 1024, quality: 0.85 });
    if (!img) return;
    setPhoto(img); setBusy(true); setMsg("");
    try {
      const r = await readPhoto(img, "name", categories);
      if (r.name) { setText(r.name); setReading(r); beep("ok"); speak(`I read: ${r.name}. Is it correct?`); }
      else { setMsg("I couldn't see a product name. Turn the front of the package to the camera and try again."); speak("I couldn't see the name. Try again."); setPhoto(null); }
    } catch (e) { setMsg((e as Error).message); setPhoto(null); } finally { setBusy(false); }
  };
  const say = async () => {
    if (listening) { listening.stop(); return; }
    setMsg("");
    const l = listen();
    setListening(l);
    try { const t = await l.done; if (t) setText(tidySpokenName(t)); else setMsg("Didn't hear anything. Press the microphone and speak."); }
    catch (e) { setMsg((e as Error).message); } finally { setListening(null); }
  };
  const hasName = text.trim().length >= 2;

  return (
    <div>
      <div className="mb-3 rounded-2xl bg-gold-50 p-3 text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-gold-700">Step 1</div>
        <div className="font-display text-xl font-extrabold text-navy-900">Show the product NAME</div>
        <div className="text-sm text-navy-500">The front of the tin, packet or bottle</div>
      </div>
      <div className="relative">
        <CameraFrame cam={cam} box="label" hint={photo ? undefined : "Front of the package in the box"} />
        {photo && (
          <div className="absolute inset-0 overflow-hidden rounded-2xl">
            <img src={photo} alt="" className="size-full object-cover" />
            {busy && <div className="absolute inset-0 grid place-items-center bg-navy-950/55"><span className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 font-bold text-navy-900"><Loader2 className="size-5 animate-spin" /> Reading the name…</span></div>}
          </div>
        )}
      </div>
      {!hasName || !photo ? (
        <Button size="lg" className="mt-3 w-full" loading={busy} disabled={!cam.ready} onClick={take}><CameraIcon className="size-6" /> Take photo</Button>
      ) : (
        <Button variant="outline" className="mt-3 w-full" onClick={() => { setPhoto(null); setReading(undefined); }}><RotateCcw className="size-4" /> Take the photo again</Button>
      )}
      {msg && <p className="mt-2 rounded-xl bg-gold-50 p-3 text-sm font-medium text-gold-700">{msg}</p>}

      <div className="mt-4">
        <span className="label">Product name</span>
        <div className="flex gap-2">
          <input aria-label="Product name" value={text} onChange={(e) => setText(e.target.value)} placeholder="Photo, speak, or type"
            className={clsx("input h-14 text-xl font-bold", hasName && "border-emerald-300 bg-emerald-50/40")} />
          {canListen() && (
            <button type="button" onClick={say} aria-label="Say the name" className={clsx("grid h-14 w-14 shrink-0 place-items-center rounded-xl", listening ? "animate-pulse bg-coral-500 text-white" : "bg-navy-900 text-white")}><Mic className="size-6" /></button>
          )}
        </div>
        {listening && <p className="mt-1 text-sm font-semibold text-coral-600">Listening… say the name now</p>}
      </div>
      <Button size="lg" variant="gold" className="mt-4 w-full" disabled={!hasName} onClick={() => onName(text.trim(), reading)}><Check className="size-6" /> {submitLabel}</Button>
    </div>
  );
}

/** Small window used by the normal product form: "read the name with the camera". */
export function NameCameraModal({ open, onClose, onName, categories }: { open: boolean; onClose: () => void; onName: (n: string, r?: AiReading) => void; categories: string[] }) {
  if (!open) return null;
  return <NameCameraInner onClose={onClose} onName={onName} categories={categories} />;
}
function NameCameraInner({ onClose, onName, categories }: { onClose: () => void; onName: (n: string, r?: AiReading) => void; categories: string[] }) {
  const cam = useCamera({});
  return (
    <Modal open onClose={onClose} title="Read the name with the camera">
      <NameReader cam={cam} categories={categories} submitLabel="Use this name" onName={(n, r) => { onName(n, r); onClose(); }} />
    </Modal>
  );
}
