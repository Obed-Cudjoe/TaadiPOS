import { useState } from "react";
import { Link } from "react-router-dom";
import { Download, KeyRound, LogOut, MessageCircle, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { useSession } from "../../lib/session";
import { updateShop } from "../../db/actions";
import { exportProducts, exportSales } from "../../lib/export";
import { OWNER_PHONE } from "../../lib/config";
import { Button, Toggle, useToast } from "../../components/ui";
import { NewPasswordForm } from "./Gate";

/** Settings → Privacy & security. Owner controls: password, devices, what support sees, data download. */
export function PrivacyTab() {
  const { shop, mode, can, pwState, signOutOthers } = useSession();
  const toast = useToast();
  const owner = can("owner");
  const [busy, setBusy] = useState<"" | "others" | "products" | "sales">("");
  const [progress, setProgress] = useState(0);
  if (!shop) return null;
  const cloud = mode === "cloud";

  return (
    <div className="space-y-5">
      <div className="flex gap-3 rounded-3xl bg-navy-900 p-5 text-white">
        <ShieldCheck className="size-8 shrink-0 text-sea-300" />
        <div>
          <div className="font-display text-lg font-extrabold">You control your shop</div>
          <p className="text-sm text-navy-200">Your password and PINs are stored scrambled. Nobody can see them, not even TaadiPOS. <Link to="/privacy" target="_blank" className="font-semibold text-sea-300 underline">What TaadiPOS can and can't do</Link></p>
        </div>
      </div>

      {!owner && <p className="rounded-2xl bg-gold-50 p-4 text-sm text-gold-700 ring-1 ring-gold-200">Only the shop owner can change these settings. Ask the owner to unlock the till with their PIN.</p>}

      {/* Password */}
      <section className="card p-6" id="password">
        <h3 className="flex items-center gap-2 font-bold"><KeyRound className="size-4 text-gold-600" /> Shop password</h3>
        {pwState === "suggested" && <p className="mt-2 rounded-xl bg-gold-50 p-3 text-sm text-gold-700 ring-1 ring-gold-200">TaadiPOS set up this password for you, so <b>choose a new one only you know</b>.</p>}
        {!cloud ? <p className="mt-2 text-sm text-navy-500">The demo shop has no password.</p>
          : owner ? (
            <>
              <p className="mt-1 mb-4 text-sm text-navy-500">The password is used to sign in a new phone or computer. Your staff don't need it; they use their PINs.</p>
              <div className="max-w-md"><NewPasswordForm submitLabel="Change password" defaultSignOutOthers={false} onDone={() => toast("Password changed. Only you know it.")} /></div>
            </>
          ) : <p className="mt-2 text-sm text-navy-500">Owner only.</p>}
      </section>

      {/* Devices */}
      <section className="card p-6">
        <h3 className="flex items-center gap-2 font-bold"><Smartphone className="size-4 text-sea-600" /> Phones &amp; computers</h3>
        <p className="mt-1 text-sm text-navy-500">Lost a phone, or a worker left? Sign out every other device that uses this shop login. This device stays signed in. Unsent sales on the other devices are kept and upload after someone signs in again with the password.</p>
        <Button className="mt-4" variant="outline" disabled={!cloud || !owner} loading={busy === "others"} onClick={async () => {
          if (!confirm("Sign out ALL other phones and computers using this shop login?\n\nTip: change your password too if a phone was stolen or someone knows it.")) return;
          setBusy("others");
          try { await signOutOthers(); toast("Other devices will be signed out within the hour (straight away when they next connect)."); }
          catch (e) { toast((e as Error).message, "error"); } finally { setBusy(""); }
        }}><LogOut className="size-4" /> Sign out all other devices</Button>
      </section>

      {/* What support sees */}
      <section className="card p-6">
        <h3 className="flex items-center gap-2 font-bold"><ShieldCheck className="size-4 text-sea-600" /> What TaadiPOS support can see</h3>
        <p className="mt-1 mb-4 text-sm text-navy-500">TaadiPOS always sees your daily sales <b>totals</b>, to help you and check your till is working. You decide about the details.</p>
        <div className={owner ? "" : "pointer-events-none opacity-60"}>
          <Toggle checked={shop.share_details !== false} onChange={async (v) => { await updateShop({ share_details: v }); toast(v ? "Support can see sales details" : "Support now sees totals only"); }}
            label="Let support see sales details" hint="Best-selling products, sales per staff member and cancelled sales. Turn off to share totals only." />
        </div>
      </section>

      {/* Download */}
      <section className="card p-6">
        <h3 className="flex items-center gap-2 font-bold"><Download className="size-4 text-sea-600" /> Download my data</h3>
        <p className="mt-1 text-sm text-navy-500">Your data belongs to you. Download it any time as files that open in Excel or Google Sheets.{cloud ? " Sales include every till in the shop (needs internet)." : ""}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" disabled={!owner} loading={busy === "products"} onClick={async () => {
            setBusy("products");
            try { const n = await exportProducts(shop.name); toast(`${n} products downloaded`); } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(""); }
          }}><Download className="size-4" /> Products &amp; stock</Button>
          <Button variant="outline" disabled={!owner} loading={busy === "sales"} onClick={async () => {
            setBusy("sales"); setProgress(0);
            try { const r = await exportSales(shop.name, setProgress); toast(`${r.sales} sales (${r.lines} lines) downloaded`); }
            catch (e) { toast((e as Error).message, "error"); } finally { setBusy(""); }
          }}><Download className="size-4" /> All sales{busy === "sales" && progress > 0 ? ` (${progress})` : ""}</Button>
        </div>
        <p className="mt-2 text-xs text-navy-400">"All sales" saves two files: one line per receipt, and one line per item sold.</p>
      </section>

      {/* Delete */}
      <section className="card p-6">
        <h3 className="flex items-center gap-2 font-bold"><Trash2 className="size-4 text-coral-600" /> Delete my data</h3>
        <p className="mt-1 text-sm text-navy-500">If you stop renting TaadiPOS, ask us to delete everything: products, sales, staff and your login. Download your data first. We delete it within 30 days of your request.</p>
        <a className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-white" target="_blank" rel="noreferrer"
          href={`https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent(`Hello, please delete the TaadiPOS data for ${shop.name} (${shop.code}). I have downloaded what I need.`)}`}><MessageCircle className="size-4" /> Request deletion on WhatsApp</a>
      </section>
    </div>
  );
}
