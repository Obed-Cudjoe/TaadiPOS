/** Money is always Ghana cedis. On screen we use the ₵ sign; on thermal printers we use "GHS" (printers lack ₵). */
export const cedi = (n: number | null | undefined, opts: { sign?: boolean } = {}) => {
  const v = Number(n || 0);
  const s = v.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return opts.sign === false ? s : `GH₵ ${s}`;
};
export const plainMoney = (n: number) =>
  Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Round to pesewas to avoid floating point drift. */
export const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const fmtDate = (iso: string | number | Date) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const fmtTime = (iso: string | number | Date) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const fmtDateTime = (iso: string | number | Date) => `${fmtDate(iso)} ${fmtTime(iso)}`;

export const todayISO = () => toISODate(new Date());
export const toISODate = (d: Date) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export const daysBetween = (fromISO: string, toISO: string) =>
  Math.round((new Date(toISO + "T00:00:00").getTime() - new Date(fromISO + "T00:00:00").getTime()) / 86400000);

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** Normalise Ghana phone numbers to 0XX XXX XXXX for display. */
export const fmtPhone = (p?: string | null) => {
  if (!p) return "";
  let d = p.replace(/\D/g, "");
  if (d.startsWith("233")) d = "0" + d.slice(3);
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : p;
};
