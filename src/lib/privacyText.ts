/** One source for the privacy promises: used on /privacy, in Settings and (mirrored) in the rental agreement. */
export const CANNOT = [
  { t: "See or recover your password or PINs", d: "They are stored scrambled (hashed). If you forget your password we can only give you a one-time password, which you must change." },
  { t: "Get into or control your phone or computer", d: "TaadiPOS is a website. It can't install anything, read your messages or see anything outside the till." },
  { t: "Change or delete your sales", d: "Once a sale is recorded, nobody can edit or delete it, not you and not us. A cancelled (voided) sale stays in the records with the reason." },
  { t: "Sell or share your data", d: "Your products, prices and sales are never sold or given to anyone: no suppliers, no competitors, no advertisers." },
];
export const CAN = [
  { t: "See your daily sales totals", d: "So we can help when you call and check that your till is working. You decide whether we may also see details (best-selling products, staff, cancelled sales)." },
  { t: "Lock the till if rent is unpaid", d: "After the grace days in your agreement. Nothing is deleted, and it unlocks as soon as rent is recorded." },
  { t: "Keep backups", d: "Your data is kept encrypted online, so a lost or broken phone doesn't lose your sales." },
];
export const PROMISES = [
  "We never sell or share your data.",
  "You can download your products and sales any time (Settings → Privacy & security).",
  "When you stop renting, we delete your data within 30 days if you ask, after you download it.",
  "We only share data if a Ghanaian court or law forces us, and we will tell you unless the law forbids it.",
];
