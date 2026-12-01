import { useEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Flashlight, FlashlightOff, SwitchCamera, ZoomIn } from "lucide-react";
import { cameraErrorMessage, captureFrame, listCameras, startCameraScan, type CameraScan } from "../hardware/scanner";

/**
 * One camera for every scanning screen (till, receive stock, add with camera).
 * Keeps the camera open; barcode reading can be paused (e.g. while photographing the product name).
 */
export function useCamera({ onCode, paused = false }: { onCode?: (code: string) => void; paused?: boolean }) {
  // The camera plays into ONE hidden video that reads barcodes and takes photos. Every screen
  // (name, barcode, numbers) shows the same live picture, so switching screens never goes black.
  const [video] = useState(() => {
    const v = document.createElement("video");
    v.muted = true; v.setAttribute("playsinline", "true"); v.setAttribute("aria-hidden", "true");
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;";
    return v;
  });
  const cb = useRef(onCode);
  cb.current = onCode;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [err, setErr] = useState("");
  const [ready, setReady] = useState(false);
  const [scan, setScan] = useState<CameraScan | null>(null);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | undefined>(() => localStorage.getItem("taadi-camera") || undefined);
  const [zoom, setZoomState] = useState<number | null>(null);
  const [torch, setTorchState] = useState(false);

  useEffect(() => {
    let s: CameraScan | undefined;
    let cancelled = false;
    setReady(false); setErr(""); setScan(null);
    document.body.appendChild(video); // iPhones only play a video that is on the page
    startCameraScan(video, (c) => cb.current?.(c), { deviceId, paused: () => pausedRef.current || !cb.current, onReady: () => !cancelled && setReady(true) })
      .then(async (x) => {
        if (cancelled) return x.stop();
        s = x; setScan(x); setZoomState(x.zoom?.value ?? null); setTorchState(false);
        setCams(await listCameras());
      })
      .catch((e) => {
        if (cancelled) return;
        // A saved camera that was unplugged: forget it and fall back to the default camera
        if (deviceId && (e as { name?: string })?.name === "OverconstrainedError") { localStorage.removeItem("taadi-camera"); setDeviceId(undefined); return; }
        setErr(cameraErrorMessage(e));
      });
    return () => { cancelled = true; s?.stop(); video.remove(); };
  }, [deviceId, video]);

  const nextCam = () => {
    if (cams.length < 2) return;
    const i = cams.findIndex((c) => c.deviceId === (deviceId ?? scan?.deviceId));
    const n = cams[(i + 1) % cams.length]!;
    localStorage.setItem("taadi-camera", n.deviceId);
    setDeviceId(n.deviceId);
  };
  const setZoom = (z: number) => { setZoomState(z); void scan?.setZoom(z); };
  const toggleTorch = () => { const on = !torch; setTorchState(on); void scan?.setTorch(on); };
  const capture = (opts?: Parameters<typeof captureFrame>[1]) => captureFrame(video, opts);

  return { err, ready, scan, cams, nextCam, zoom, setZoom, torch, toggleTorch, capture };
}

export type Camera = ReturnType<typeof useCamera>;

/** The picture + guide box + controls. `box`: "barcode" = wide short box, "label" = big box for the product name. */
export function CameraFrame({ cam, box, ok, children, hint }: { cam: Camera; box: "barcode" | "label" | "digits"; ok?: boolean; children?: ReactNode; hint?: ReactNode }) {
  const mirrored = cam.scan?.mirrored ?? false;
  const ref = useRef<HTMLVideoElement>(null);
  const stream = cam.scan?.stream;
  useEffect(() => {
    const v = ref.current;
    if (!v || !stream) return;
    v.srcObject = stream;
    void v.play().catch(() => { /* shown as soon as the browser allows */ });
    return () => { v.srcObject = null; };
  }, [stream]);
  const z = cam.scan?.zoom;
  const zoomSteps = z ? [z.min, ...[1.5, 2, 3, 4].filter((v) => v > z.min && v <= z.max)] : [];
  return (
    <div className="relative overflow-hidden rounded-2xl bg-navy-950">
      <video ref={ref} onClick={() => void cam.scan?.refocus()} className={clsx("aspect-[4/3] w-full object-cover", mirrored && "-scale-x-100")} muted playsInline />
      <div className={clsx("pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border-[3px] shadow-[0_0_0_9999px_rgb(6_20_35/0.45)] transition-colors",
        box === "barcode" ? "h-[50%] w-[72%]" : box === "digits" ? "h-[34%] w-[46%]" : "h-[80%] w-[86%]",
        ok ? "border-emerald-400" : "border-gold-300")}>
        {box !== "label" && cam.ready && !ok && <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse rounded bg-coral-500/80" />}
      </div>
      {!cam.ready && !cam.err && (
        <div className="absolute inset-0 grid place-items-center text-sm font-semibold text-white/90">
          <span className="flex items-center gap-2 rounded-full bg-navy-950/70 px-4 py-2"><span className="size-2 animate-ping rounded-full bg-gold-300" /> Starting camera…</span>
        </div>
      )}
      {hint && <div className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-fit max-w-[90%] rounded-full bg-navy-950/75 px-4 py-1.5 text-center text-sm font-bold text-white">{hint}</div>}
      <div className="absolute right-2 top-2 flex flex-col gap-2">
        {cam.cams.length > 1 && (
          <button type="button" onClick={cam.nextCam} aria-label="Switch camera" className="grid size-11 place-items-center rounded-full bg-navy-950/70 text-white hover:bg-navy-950"><SwitchCamera className="size-5" /></button>
        )}
        {cam.scan?.torch && (
          <button type="button" onClick={cam.toggleTorch} aria-label="Flashlight" className={clsx("grid size-11 place-items-center rounded-full", cam.torch ? "bg-gold-400 text-navy-950" : "bg-navy-950/70 text-white")}>
            {cam.torch ? <Flashlight className="size-5" /> : <FlashlightOff className="size-5" />}
          </button>
        )}
      </div>
      {zoomSteps.length > 1 && (
        <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-navy-950/70 p-1 text-xs font-bold text-white">
          <ZoomIn className="ml-1.5 size-4 opacity-70" />
          {zoomSteps.map((v) => (
            <button type="button" key={v} onClick={() => cam.setZoom(v)} className={clsx("min-w-9 rounded-full px-2 py-1.5", Math.abs((cam.zoom ?? 0) - v) < 0.05 ? "bg-gold-400 text-navy-950" : "hover:bg-white/10")}>{v === z!.min ? "1" : v}×</button>
          ))}
        </div>
      )}
      {children}
      {cam.err && <div className="absolute inset-0 grid place-items-center bg-navy-950/85 p-6 text-center text-sm font-semibold text-white">{cam.err}</div>}
    </div>
  );
}
