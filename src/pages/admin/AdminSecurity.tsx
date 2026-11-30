import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CheckCircle2, Copy, ShieldAlert, ShieldCheck, Smartphone } from "lucide-react";
import { Badge, Button, Field, Modal } from "../../components/ui";

/**
 * ADMIN 2-STEP LOGIN (authenticator app codes, "TOTP").
 * With it on, your admin powers need your password AND a 6-digit code from Google Authenticator /
 * Microsoft Authenticator on your phone. A stolen password alone is useless; the database itself
 * refuses admin access without the code (see is_platform_admin() in migration 0003).
 */

/** true when this login has 2-step turned on but hasn't entered the code yet */
export async function needsSecondStep(sb: SupabaseClient): Promise<boolean> {
  const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.nextLevel === "aal2" && data.currentLevel !== "aal2";
}

async function verifiedFactor(sb: SupabaseClient) {
  const { data } = await sb.auth.mfa.listFactors();
  return data?.totp?.find((f) => f.status === "verified") ?? null;
}

const clean = (s: string) => s.replace(/\D/g, "").slice(0, 6);

/** Shown after the password when 2-step is on */
export function SecondStepForm({ sb, onDone, onCancel }: { sb: SupabaseClient; onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (c: string) => {
    setBusy(true); setErr("");
    const f = await verifiedFactor(sb);
    if (!f) { setBusy(false); return onDone(); }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code: c });
    setBusy(false);
    if (error) { setErr(/invalid|expired/i.test(error.message) ? "Wrong or expired code. Check your authenticator app and try again." : error.message); setCode(""); return; }
    onDone();
  };
  return (
    <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) void submit(code); }}>
      <div className="flex items-start gap-3 rounded-2xl bg-sea-50 p-3 text-sm text-navy-700">
        <Smartphone className="mt-0.5 size-5 shrink-0 text-sea-600" />
        <span>Open your <b>authenticator app</b> and type the 6-digit code for <b>TaadiPOS</b>.</span>
      </div>
      <Field autoFocus label="6-digit code" inputMode="numeric" autoComplete="one-time-code" value={code} error={err}
        className="[&_input]:text-center [&_input]:font-display [&_input]:text-2xl [&_input]:tracking-[0.5em]"
        onChange={(e) => { const c = clean(e.target.value); setCode(c); if (c.length === 6) void submit(c); }} />
      <Button className="w-full" size="lg" loading={busy} disabled={code.length !== 6}><ShieldCheck className="size-5" /> Confirm</Button>
      <button type="button" onClick={onCancel} className="w-full text-center text-sm text-navy-400 hover:text-navy-700">Use a different account</button>
    </form>
  );
}

/** Header button → turn 2-step on/off */
export function TwoStepModal({ sb, open, onClose, toast }: { sb: SupabaseClient; open: boolean; onClose: () => void; toast: (m: string, k?: "ok" | "error" | "info") => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEnroll(null); setCode(""); setErr("");
    void verifiedFactor(sb).then((f) => setOn(!!f));
  }, [open, sb]);

  const start = async () => {
    setBusy(true); setErr("");
    // remove half-finished setups first
    const { data } = await sb.auth.mfa.listFactors();
    for (const f of data?.all ?? []) if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data: e, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `TaadiPOS admin ${new Date().toISOString().slice(0, 10)}`, issuer: "TaadiPOS" });
    setBusy(false);
    if (error || !e) return setErr(error?.message ?? "Could not start");
    setEnroll({ id: e.id, qr: e.totp.qr_code, secret: e.totp.secret });
  };
  const confirm = async () => {
    if (!enroll) return;
    setBusy(true); setErr("");
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    setBusy(false);
    if (error) { setErr("That code didn't match. Wait for a new code in the app and type it again."); setCode(""); return; }
    setOn(true); setEnroll(null); toast("2-step login is ON");
  };
  const turnOff = async () => {
    if (!confirm_("Turn off 2-step login? Your admin panel will be protected by your password only.")) return;
    setBusy(true);
    const f = await verifiedFactor(sb);
    const { error } = f ? await sb.auth.mfa.unenroll({ factorId: f.id }) : { error: null };
    setBusy(false);
    if (error) return toast(error.message, "error");
    setOn(false); toast("2-step login is off");
  };

  return (
    <Modal open={open} onClose={onClose} size="md" title="2-step login" subtitle="Password + a 6-digit code from your phone. Strongly recommended for this admin panel.">
      {on === null && <p className="py-6 text-center text-sm text-navy-400">Checking…</p>}
      {on === true && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800">
            <ShieldCheck className="size-8 shrink-0" />
            <div><div className="font-bold">2-step login is ON <Badge tone="green">Protected</Badge></div><div className="text-sm">Each sign-in asks for a code from your authenticator app.</div></div>
          </div>
          <p className="text-sm text-navy-500">New phone? Turn it off here while you still have the old phone, then turn it on again and scan the new code.</p>
          <Button variant="outline" className="w-full" loading={busy} onClick={turnOff}>Turn off 2-step login</Button>
        </div>
      )}
      {on === false && !enroll && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-gold-50 p-4 text-gold-700 ring-1 ring-gold-200">
            <ShieldAlert className="size-8 shrink-0" />
            <div className="text-sm">Right now <b>only your password</b> protects every shop's data and rent records. Anyone who gets it could sign in.</div>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-navy-600">
            <li>Install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b> on your phone (free).</li>
            <li>Tap the button below and scan the QR code with the app.</li>
            <li>Type the 6-digit code the app shows.</li>
          </ol>
          {err && <p className="text-sm text-coral-600">{err}</p>}
          <Button className="w-full" size="lg" loading={busy} onClick={start}><ShieldCheck className="size-5" /> Turn on 2-step login</Button>
        </div>
      )}
      {enroll && (
        <div className="space-y-4">
          <div className="grid place-items-center rounded-2xl bg-white p-3 ring-1 ring-navy-100">
            <img src={enroll.qr} alt="QR code for your authenticator app" className="size-48" />
          </div>
          <div className="rounded-xl bg-navy-50 p-3 text-xs text-navy-500">
            Can't scan? In the app choose "Enter a setup key" and type:
            <button type="button" className="mt-1 flex w-full items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 font-mono text-sm font-bold tracking-wider text-navy-900 ring-1 ring-navy-100"
              onClick={() => { void navigator.clipboard?.writeText(enroll.secret); toast("Key copied"); }}>
              <span className="break-all text-left">{enroll.secret.match(/.{1,4}/g)?.join(" ")}</span><Copy className="size-4 shrink-0" />
            </button>
          </div>
          <Field autoFocus label="6-digit code from the app" inputMode="numeric" autoComplete="one-time-code" value={code} error={err}
            className="[&_input]:text-center [&_input]:font-display [&_input]:text-2xl [&_input]:tracking-[0.5em]"
            onChange={(e) => setCode(clean(e.target.value))} onKeyDown={(e) => e.key === "Enter" && code.length === 6 && void confirm()} />
          <Button className="w-full" size="lg" loading={busy} disabled={code.length !== 6} onClick={confirm}><CheckCircle2 className="size-5" /> Confirm and turn on</Button>
          <p className="text-xs text-navy-400">Keep your phone safe. If you lose it, the platform owner's Supabase dashboard (Authentication → Users → your account → remove factor) can reset it.</p>
        </div>
      )}
    </Modal>
  );
}

const confirm_ = (m: string) => window.confirm(m);
