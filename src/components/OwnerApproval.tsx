import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, X } from "lucide-react";
import type { Staff } from "../db/db";
import { useSession } from "../lib/session";
import { allowed, canApprove, type PermKey } from "../lib/perms";
import { pinFailed, pinOk, pinWaitSeconds, verifyPin } from "../lib/pin";
import { Button } from "./ui";

/**
 * "Ask owner" — when someone tries something they're not allowed to do alone (cancel a sale, cut a price,
 * big discount, lower stock…), the owner types their PIN on the spot. The approver's name is saved in
 * the activity log next to the action.
 *
 *   const { gate, approval } = useApproval();
 *   const ok = await gate("void", "Cancel receipt A7-000123 (GH₵45.00)");
 *   if (!ok) return;            // cancelled
 *   doIt(ok.by);                // ok.by = approver's name, or null when allowed alone
 *   …
 *   {approval}                  // render once in the component
 */
export type GateResult = { by: string | null } | null;
interface Req { perm: PermKey; what: string; approver: (s: Staff) => boolean; resolve: (r: GateResult) => void }

export function useApproval() {
  const { staff } = useSession();
  const [req, setReq] = useState<Req | null>(null);
  const gate = useCallback(
    (perm: PermKey, what: string, opts: { alone?: boolean; approver?: (s: Staff) => boolean } = {}): Promise<GateResult> => {
      const alone = opts.alone ?? allowed(staff, perm);
      if (alone) return Promise.resolve({ by: null });
      return new Promise((resolve) => setReq({ perm, what, approver: opts.approver ?? ((s) => canApprove(s, perm)), resolve }));
    },
    [staff],
  );
  const done = (r: GateResult) => { req?.resolve(r); setReq(null); };
  const approval = req ? <ApprovalDialog req={req} onDone={done} /> : null;
  return { gate, approval };
}

function ApprovalDialog({ req, onDone }: { req: Req; onDone: (r: GateResult) => void }) {
  const { shop, staff, staffList } = useSession();
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const approvers = staffList.filter((s) => s.id !== staff?.id && req.approver(s));
  const owner = staffList.find((s) => s.role === "owner");

  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  // Esc closes only THIS box (not the form behind it)
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); doneRef.current(null); } };
    window.addEventListener("keydown", h, true);
    input.current?.focus();
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  const check = async (p: string) => {
    if (!shop || p.length !== 4) return;
    const wait = pinWaitSeconds();
    if (wait > 0) { setErr(`Too many wrong PINs. Wait ${wait}s.`); setPin(""); return; }
    setBusy(true);
    let who: Staff | undefined;
    for (const s of approvers) if (await verifyPin(shop.id, p, s.pin_hash)) { who = s; break; }
    setBusy(false);
    if (!who) { pinFailed(); setErr("That PIN can't approve this."); setPin(""); input.current?.focus(); return; }
    pinOk();
    onDone({ by: who.name });
  };

  return createPortal(
    <div data-modal className="fixed inset-0 z-[70] flex items-end justify-center bg-navy-950/70 p-0 backdrop-blur-sm animate-fade sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onDone(null); }}>
      <div role="dialog" aria-label="Owner approval" className="w-full max-w-sm overflow-hidden rounded-t-3xl bg-white shadow-[var(--shadow-lift)] animate-slide-up sm:rounded-3xl">
        <div className="flex items-start gap-3 bg-navy-950 px-5 py-4 text-white">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold-400 text-navy-950"><ShieldCheck className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold">Ask the owner</h2>
            <p className="text-xs text-navy-300">{staff?.name ?? "This user"} isn't allowed to do this alone.</p>
          </div>
          <button onClick={() => onDone(null)} aria-label="Close" className="rounded-full p-1 text-navy-300 hover:bg-white/10"><X className="size-5" /></button>
        </div>
        <div className="px-5 py-4">
          <p className="rounded-xl bg-gold-50 p-3 text-sm font-semibold text-navy-800 ring-1 ring-gold-100">{req.what}</p>
          {approvers.length === 0 ? (
            <p className="mt-4 text-sm text-coral-600">Nobody else on this till can approve this. {owner ? `${owner.name} (owner)` : "The owner"} must do it.</p>
          ) : (
            <>
              <label className="mt-4 block">
                <span className="label">{owner && approvers.some((a) => a.id === owner.id) ? `${owner.name}'s PIN` : "Owner's PIN"}{approvers.length > 1 ? " (or a trusted manager's)" : ""}</span>
                <input ref={input} aria-label="Approver PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin}
                  onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 4); setPin(v); setErr(""); if (v.length === 4) void check(v); }}
                  className="input text-center font-mono text-2xl tracking-[0.6em]" placeholder="••••" />
              </label>
              {err && <p className="mt-2 text-sm font-semibold text-coral-600">{err}</p>}
              <p className="mt-3 text-xs text-navy-400">The approver's name is saved in the activity log. Nobody can delete it.</p>
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-navy-100 bg-navy-50/40 px-5 py-3">
          <Button variant="ghost" onClick={() => onDone(null)}>Cancel</Button>
          {approvers.length > 0 && <Button variant="dark" loading={busy} disabled={pin.length !== 4} onClick={() => void check(pin)}>Approve</Button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
