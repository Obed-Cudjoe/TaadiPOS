import { useState } from "react";
import { CheckCircle2, Copy, FileSignature, KeyRound, MessageCircle, Printer, ShieldCheck, Trash2 } from "lucide-react";
import type { AdminShop } from "../../db/db";
import { OWNER_NAME, OWNER_PHONE, PLANS } from "../../lib/config";
import { cedi, fmtDate } from "../../lib/format";
import { linesToHtml, type RLine } from "../../hardware/receipt";
import { Button, Field, Modal } from "../../components/ui";

/**
 * OWNER ACCESS: how a shop owner gets into TaadiPOS without the platform admin ever knowing their
 * password or PIN:
 *  - the admin hands over the login email + a TEMPORARY password (one-time use);
 *  - at first sign-in the owner must choose their own password, then creates their own PIN.
 */
export interface Handover { shop: Pick<AdminShop, "name" | "code" | "owner_name" | "phone">; email: string; temp_password: string; reason: "new" | "reset" }

const appUrl = () => `${window.location.origin}/app`;
const waNumber = (phone?: string | null) => (phone ?? "").replace(/\D/g, "").replace(/^0/, "233");

function handoverText(h: Handover) {
  const hi = h.shop.owner_name ? `Hello ${h.shop.owner_name.split(" ")[0]},` : "Hello,";
  return [
    hi,
    h.reason === "new" ? `your TaadiPOS shop "${h.shop.name}" is ready.` : `here is a new temporary password for "${h.shop.name}".`,
    "",
    `1. Open: ${appUrl()}`,
    `2. Email: ${h.email}`,
    `3. Temporary password: ${h.temp_password}`,
    "",
    "When you sign in, TaadiPOS asks you to choose YOUR OWN password" + (h.reason === "new" ? " and your own 4-digit PIN." : "."),
    "After that only you know them. Not even TaadiPOS can see them.",
    `Your data & privacy: ${window.location.origin}/privacy`,
  ].join("\n");
}

function printSlip(h: Handover) {
  const L: RLine[] = [
    { t: "TaadiPOS", align: "center", bold: true, big: true },
    { t: h.reason === "new" ? "YOUR SHOP LOGIN" : "NEW TEMPORARY PASSWORD", align: "center", bold: true }, { hr: true },
    { t: h.shop.name, bold: true }, { t: `Shop code: ${h.shop.code}` }, { hr: true, char: "-" },
    { t: "Open:" }, { t: appUrl() }, { t: "Email:" }, { t: h.email, bold: true }, { t: "Temporary password:" }, { t: h.temp_password, bold: true, big: true },
    { hr: true, char: "-" },
    { t: "On first sign-in you choose" }, { t: "YOUR OWN password" + (h.reason === "new" ? " and PIN." : ".") },
    { t: "This temporary password then" }, { t: "stops working. Nobody else" }, { t: "will know yours, not even" }, { t: "TaadiPOS." },
    { hr: true }, { t: `Help: ${OWNER_NAME} ${OWNER_PHONE.replace(/^233/, "0")}`, align: "center" }, { feed: 3 },
  ];
  const w = window.open("", "_blank", "width=380,height=640");
  if (w) { w.document.write(linesToHtml(L, 58)); w.document.close(); setTimeout(() => w.print(), 300); }
}

export function HandoverModal({ h, onClose }: { h: Handover | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  if (!h) return null;
  const wa = waNumber(h.shop.phone);
  return (
    <Modal open onClose={onClose} size="md" title={h.reason === "new" ? "Shop created: give the owner their login" : "New temporary password"}
      subtitle="This password works ONCE. At first sign-in the owner must choose their own password, so you'll never know it.">
      <div className="space-y-3">
        <div className="rounded-2xl bg-navy-900 p-4 text-white">
          <div className="text-xs font-semibold uppercase tracking-wider text-navy-300">{h.shop.name} · {h.shop.code}</div>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-navy-300">Open</dt><dd className="font-mono">{appUrl().replace(/^https?:\/\//, "")}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-navy-300">Email</dt><dd className="break-all font-mono font-bold">{h.email}</dd></div>
            <div className="flex items-center justify-between gap-3"><dt className="text-navy-300">Temporary password</dt><dd className="rounded-lg bg-gold-400 px-2.5 py-1 font-mono text-base font-extrabold text-navy-950">{h.temp_password}</dd></div>
          </dl>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button variant="outline" onClick={async () => { await navigator.clipboard?.writeText(handoverText(h)); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
            {copied ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy"}
          </Button>
          <a className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-white" target="_blank" rel="noreferrer"
            href={`https://wa.me/${wa}?text=${encodeURIComponent(handoverText(h))}`}><MessageCircle className="size-4" /> WhatsApp</a>
          <Button variant="outline" onClick={() => printSlip(h)}><Printer className="size-4" /> Print slip</Button>
        </div>
        <div className="flex gap-2 rounded-2xl bg-sea-50 p-3 text-sm text-sea-800">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <span>Tell the owner: <b>"Choose a password only you know. I can't see it, and I can't see your PIN."</b> Ask them to keep this slip until they've signed in, then throw it away.</span>
        </div>
      </div>
    </Modal>
  );
}

export function ResetPasswordModal({ shop, onClose, onConfirm }: { shop: AdminShop | null; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!shop) return null;
  return (
    <Modal open onClose={onClose} size="sm" title={`Reset password for ${shop.name}?`}
      subtitle="Use this when the owner has forgotten their password."
      footer={<Button loading={busy} onClick={async () => { setBusy(true); setErr(""); try { await onConfirm(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}><KeyRound className="size-4" /> Make temporary password</Button>}>
      <ul className="list-disc space-y-1.5 pl-5 text-sm text-navy-600">
        <li>Their old password stops working.</li>
        <li>You get a <b>one-time temporary password</b> to give them.</li>
        <li>When they sign in, they must choose a new password of their own.</li>
        <li>Tills that are already signed in keep working. No sales are lost.</li>
      </ul>
      {err && <p className="mt-3 rounded-xl bg-coral-50 p-3 text-sm text-coral-700">{err}</p>}
    </Modal>
  );
}

export function DeleteShopSection({ shop, onDelete }: { shop: AdminShop; onDelete: (code: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="mt-6 rounded-2xl p-4 ring-1 ring-coral-200">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-bold text-coral-700">Delete this shop</div>
          <div className="text-xs text-navy-500">When a shop stops renting and asks you to delete their data.</div>
        </div>
        {!open && <Button size="sm" variant="outline" className="!text-coral-600" onClick={() => setOpen(true)}><Trash2 className="size-4" /> Delete…</Button>}
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="rounded-xl bg-coral-50 p-3 text-sm text-coral-800">This <b>permanently</b> deletes {shop.name}: products, every sale, stock history, staff, rent records and its login. It can't be undone. Suggest the owner downloads their data first (Settings → Privacy &amp; security).</p>
          <Field label={`Type the shop code ${shop.code} to confirm`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} error={err} autoComplete="off" />
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => { setOpen(false); setCode(""); setErr(""); }}>Cancel</Button>
            <Button className="!bg-coral-600 hover:!bg-coral-700" disabled={code !== shop.code} loading={busy}
              onClick={async () => { setBusy(true); setErr(""); try { await onDelete(code); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}>
              <Trash2 className="size-4" /> Delete permanently
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- printable rental agreement
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function printAgreement(shop: AdminShop) {
  const plan = PLANS[shop.plan];
  const today = fmtDate(new Date());
  const site = window.location.origin;
  const blank = (s?: string | null) => (s ? esc(s) : "<span class='line'></span>");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>TaadiPOS rental agreement · ${esc(shop.name)}</title>
<style>
  @page { size: A4; margin: 16mm 16mm 18mm; }
  * { box-sizing: border-box; }
  body { font: 10.5pt/1.45 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #0B1F33; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #14a394; padding-bottom: 8px; }
  .brand { font-size: 20pt; font-weight: 800; letter-spacing: -0.02em; } .brand span { color: #14a394; }
  h1 { font-size: 14pt; margin: 14px 0 2px; } .sub { color: #51657a; margin: 0 0 10px; }
  h2 { font-size: 11pt; margin: 14px 0 4px; color: #0B1F33; }
  table.facts { width: 100%; border-collapse: collapse; margin: 8px 0 4px; }
  table.facts td { border: 1px solid #d5dee8; padding: 5px 8px; vertical-align: top; } table.facts td:first-child { width: 32%; color: #51657a; background: #f4f7fa; }
  ol { margin: 4px 0; padding-left: 18px; } li { margin: 2px 0; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 6px 0; }
  .box { border: 1px solid #d5dee8; border-radius: 6px; padding: 7px 10px; } .box b { display: block; margin-bottom: 3px; }
  .yes b { color: #0e7d71; } .no b { color: #c2412b; }
  .line { display: inline-block; min-width: 160px; border-bottom: 1px solid #0B1F33; height: 1em; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 26px; }
  .sign div { border-top: 1px solid #0B1F33; padding-top: 4px; font-size: 9.5pt; color: #51657a; }
  .note { margin-top: 14px; font-size: 8.5pt; color: #7a8a9a; }
</style></head><body>
<div class="head"><div class="brand">Taadi<span>POS</span></div><div>Agreement date: <b>${today}</b></div></div>
<h1>Point-of-sale rental agreement</h1>
<p class="sub">Between <b>TaadiPOS</b>, Takoradi ("TaadiPOS"), and the shop below ("the Shop").</p>
<table class="facts">
  <tr><td>Shop name</td><td><b>${esc(shop.name)}</b> (code ${esc(shop.code)})</td></tr>
  <tr><td>Owner</td><td>${blank(shop.owner_name)}</td></tr>
  <tr><td>Phone</td><td>${blank(shop.phone)}</td></tr>
  <tr><td>Location</td><td>${blank(shop.address || shop.area)}</td></tr>
  <tr><td>Plan</td><td>${esc(plan?.name ?? shop.plan)}: ${esc(plan?.blurb ?? "")}</td></tr>
  <tr><td>Monthly rent</td><td><b>${esc(cedi(shop.monthly_fee))}</b> per month, paid in cash</td></tr>
  <tr><td>Paid / trial until</td><td>${esc(fmtDate(shop.paid_until))}</td></tr>
  <tr><td>TaadiPOS contact</td><td>${esc(OWNER_PHONE.replace(/^233/, "0"))} (call or WhatsApp)</td></tr>
</table>

<h2>1. The service</h2>
<ol><li>TaadiPOS rents the Shop the right to use the TaadiPOS till software (sales, stock, receipts, reports) on the Shop's own phones, tablets or computers, with online backup.</li>
<li>The till works without internet. Sales upload automatically when data or Wi-Fi returns.</li>
<li>Printers, scanners and devices belong to the Shop unless agreed in writing.</li></ol>

<h2>2. Rent and payment</h2>
<ol><li>Rent is <b>${esc(cedi(shop.monthly_fee))}</b> per month, paid in cash to TaadiPOS. TaadiPOS gives a receipt for every payment.</li>
<li>If rent is not paid by the due date, the till keeps working for <b>${esc(shop.grace_days)}</b> grace day(s), then locks: no new sales can be recorded until rent is paid. <b>No data is deleted</b> when a till is locked, and it unlocks as soon as payment is recorded.</li>
<li>Rent already paid covers that month. It is not refunded if the Shop stops early.</li></ol>

<h2>3. Your password and PINs</h2>
<ol><li>TaadiPOS gives a <b>one-time temporary password</b>. At first sign-in the Shop must choose its own password, and the owner creates their own 4-digit PIN and their staff's PINs.</li>
<li>Passwords and PINs are stored scrambled (hashed). <b>TaadiPOS cannot see or recover them.</b> If a password is forgotten, TaadiPOS can only issue a new temporary one, which the Shop must change again.</li>
<li>The Shop keeps its password and PINs secret, and can sign out other devices at any time from Settings → Privacy &amp; security.</li></ol>

<h2>4. Your data</h2>
<p>The Shop owns its business data (products, prices, sales, stock, staff names).</p>
<div class="cols">
  <div class="box no"><b>TaadiPOS cannot</b>see or recover passwords or PINs · control, enter or "hack" the Shop's devices · change or delete recorded sales (nobody can, not even the Shop) · sell or share the Shop's data with anyone.</div>
  <div class="box yes"><b>TaadiPOS can</b>see the Shop's daily sales totals, to give support and check the till works · see detailed sales (top products, staff, cancelled sales) <i>only if the owner allows it</i> in Settings · lock the till for unpaid rent (section 2) · keep encrypted backups.</div>
</div>
<ol><li>Data is sent over encrypted connections (HTTPS) and stored encrypted by our database provider (Supabase).</li>
<li>The Shop can download its products and sales at any time (Settings → Privacy &amp; security → Download my data).</li>
<li>When this agreement ends, TaadiPOS deletes the Shop's data within 30 days if the Shop asks, after giving the Shop a chance to download it.</li>
<li>TaadiPOS will only share data if a Ghanaian court or law requires it, and will tell the Shop unless the law forbids it.</li></ol>

<h2>5. Support and ending the agreement</h2>
<ol><li>TaadiPOS helps by phone, WhatsApp or visit during business hours, and fixes faults in the software as soon as reasonably possible.</li>
<li>Either side can end this agreement with 7 days' notice. TaadiPOS can end it at once if the system is misused.</li></ol>

<p>Full privacy notice: ${esc(site)}/privacy</p>
<div class="sign">
  <div>For the Shop: name, signature &amp; date</div>
  <div>For TaadiPOS: name, signature &amp; date</div>
</div>
<p class="note">Two copies: one for the Shop, one for TaadiPOS. This is a plain-language agreement template, not legal advice.</p>
</body></html>`;
  const w = window.open("", "_blank", "width=900,height=1000");
  if (w) { w.document.write(html); w.document.close(); setTimeout(() => w.print(), 400); }
}

export const AgreementIcon = FileSignature;
