import { useState } from "react";
import { Banknote } from "lucide-react";
import { recordCashCount } from "../db/actions";
import { useSession } from "../lib/session";
import { cedi, r2 } from "../lib/format";
import { Button, Field, Modal, useToast } from "./ui";

/**
 * End-of-day / end-of-shift cash count. The person closing counts the notes and coins; the app compares
 * with the cash sales it recorded and saves SHORT / OVER with their name in the activity log (can't be changed).
 */
export function CashCountModal({ open, onClose, expected, scope }: { open: boolean; onClose: () => void; expected: number; scope: string }) {
  const { shop, staff } = useSession();
  const toast = useToast();
  const [counted, setCounted] = useState("");
  const [float, setFloat] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const c = Number(counted || 0), f = Number(float || 0);
  const exp = r2(expected + f);
  const diff = r2(c - exp);
  const close = () => { setCounted(""); setFloat(""); setNote(""); onClose(); };
  return (
    <Modal open={open} onClose={close} size="sm" title="Count the cash" subtitle={`${scope} · counted by ${staff?.name ?? ""}`}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
        <Button loading={busy} disabled={counted === ""} onClick={async () => {
          if (!shop || !staff) return;
          if (diff < 0 && !note.trim() && !confirm(`The drawer is SHORT by ${cedi(-diff)}. Save anyway without a note?`)) return;
          setBusy(true);
          try {
            await recordCashCount({ shop_id: shop.id, actor: { id: staff.id, name: staff.name }, scope, expected, float: f, counted: c, note: note.trim() });
            toast(diff === 0 ? "Cash count saved · exact" : diff < 0 ? `Saved · SHORT ${cedi(-diff)}` : `Saved · over ${cedi(diff)}`, diff < 0 ? "error" : "ok");
            close();
          } finally { setBusy(false); }
        }}>Save count</Button></>}>
      <div className="rounded-2xl bg-navy-50 p-4 text-sm">
        <div className="flex justify-between"><span className="text-navy-500">Cash sales recorded</span><b className="tabular">{cedi(expected)}</b></div>
        {f > 0 && <div className="flex justify-between"><span className="text-navy-500">+ Starting float</span><b className="tabular">{cedi(f)}</b></div>}
        <div className="mt-1 flex justify-between border-t border-navy-100 pt-1"><span className="font-semibold">Expected in drawer</span><b className="tabular">{cedi(exp)}</b></div>
      </div>
      <div className="mt-4 grid gap-3">
        <Field label="Cash counted (GH₵)" inputMode="decimal" autoFocus value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0.00" />
        <Field label="Starting float (GH₵)" hint="Change money that was in the drawer this morning. Leave empty if none." inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0.00" />
      </div>
      {counted !== "" && (
        <div className={`mt-4 flex items-center gap-3 rounded-2xl p-4 ${diff === 0 ? "bg-emerald-50 text-emerald-700" : diff < 0 ? "bg-coral-50 text-coral-700" : "bg-gold-50 text-gold-700"}`}>
          <Banknote className="size-6 shrink-0" />
          <div><div className="font-display text-xl font-extrabold">{diff === 0 ? "Exact ✓" : diff < 0 ? `Short ${cedi(-diff)}` : `Over ${cedi(diff)}`}</div>
            <div className="text-xs">Saved in the activity log with your name. It can't be changed later.</div></div>
        </div>
      )}
      {counted !== "" && diff !== 0 && <Field className="mt-3" label="What happened? (note)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. gave change from own pocket, MoMo recorded as cash…" />}
    </Modal>
  );
}
