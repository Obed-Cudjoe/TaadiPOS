# TaadiPOS 🇬🇭

**A fast, offline-first point-of-sale system for busy shops in Takoradi and across Ghana. You rent it to shops for a monthly fee, paid in cash.**

Provision shops, mini-marts, pharmacies, cosmetics, boutiques and spare-parts shops use it to:

- scan barcodes;
- print receipts on cheap thermal printers;
- take Cash or MoMo (no selling on credit);
- track stock and customers who owe them;
- see their profit.

You, the owner of TaadiPOS, get an **admin panel**. There you record each shop's cash rent and lock any till that hasn't paid.

| Part | Address | Who uses it |
|---|---|---|
| Website (marketing + "Book a demo" form) | `/` | Shop owners who might buy |
| The till (POS) | `/app` | Shops you rent to (cashiers, managers, owners) |
| Admin panel | `/admin` | **You**: shops, rent, locking, leads |

**Stack:** React + Vite + Tailwind (frontend) · **Cloudflare Workers + static assets** (hosting + `/api` Worker, deployed with the `cf` CLI) · **Supabase** (database + logins) · **GitHub** (code, pushed with GitHub Desktop).
**Cost to run:** GH₵0/month on the free tiers until you have a lot of shops.

---

## Try it in 1 minute (no setup)

With no Supabase keys, TaadiPOS runs in **Demo mode**. Everything works, but the data stays only in that browser.

1. Open **`/demo`** and tap **"Open the demo shop"**. The demo is kept off the real shop login (`/app`), so cashiers can never start it by mistake, and `/demo` refuses to open on a device signed in to a real shop.
2. Enter a PIN:

   | Person | Role | PIN |
   |---|---|---|
   | Auntie Esi | Owner | **1234** |
   | Abena | Manager | **2222** |
   | Kojo | Cashier | **0000** |

3. Open `/admin` and tap **"Preview with demo shops"** to see the rental panel.

---

## What's inside

**Two separate areas inside each shop**

When someone enters their PIN, TaadiPOS sends them to their own area:

| | 🧑‍💼 **Owner panel** (`/app/owner`) | 🛒 **Seller / till** (`/app/sell`) |
|---|---|---|
| Who | Shop owner & managers | Cashiers (and the owner when they sell) |
| Look | Navy + gold, labelled sidebar | Teal, big buttons, nothing to distract |
| Shows | Today's sales vs yesterday, profit, cash expected in drawer, MoMo, average sale, **live sales feed**, **watch list** (voids, discounts, stock removals, low stock), staff performance, 7-day trend | Sell screen, **My shift** (only their own sales and cash to hand over), Customer book |
| Can do | Products & stock, all sales + void, reports & end-of-day, staff & PINs, shop settings, printer, subscription | Sell, reprint receipts, connect printer |
| Never sees | | Costs, profit, other staff, settings |

The owner taps **Open till** to sell and **Owner** to go back. The owner can also log in from home on their phone and watch the shop live (cloud mode).

- **Sell:** tap or scan, cash keypad with quick notes, automatic change, MoMo, hold and resume, **F2** search and **F9** charge.
- **Products:** prices, cost, margin, stock, low-stock alerts, restock and adjust history, **Receive stock** (scan a whole supplier delivery, and unknown barcodes become new products), categories, CSV export, barcode generator.
- **Sales & audit:** filter by day, cashier and payment method; reprint; void (manager only), which puts the stock back.
- **Reports:** by hour or day, payment split, top sellers, profit, by cashier, and a printable **end-of-day cash-up**.
- **Works offline**, installs like an app, and enforces rent (reminder, then 3-day grace, then lock).

**Admin (`/admin`)**
- Every shop with Paid / Due soon / Overdue / Locked status, sorted with the most urgent first.
- **Record cash:** choose 1, 2, 3, 6 or 12 months and the paid-until date moves forward. You can print a rent receipt.
- Lock or unlock a till, edit plan and fee, send a WhatsApp reminder.
- **New shop:** creates the shop, its login and the owner PIN in one step.
- **Leads:** requests from the website's demo form.

**Hardware:** 58mm and 80mm ESC/POS thermal printers (Bluetooth, USB, Serial/COM, or the RawBT app) and any USB, 2.4G or Bluetooth barcode scanner. The camera works as a scanner too: laptop webcams, USB webcams, Android and iPhone (built-in reader, works offline). See **[docs/HARDWARE.md](docs/HARDWARE.md)**.

---

## Go live (summary)

The full guide is in **[docs/DEPLOY.md](docs/DEPLOY.md)**. In short:

1. **Supabase** project `TaadiPOS` is already set up (schema applied, sign-up disabled).
2. **GitHub:** commit and push with **GitHub Desktop**.
3. **Secrets:** create `secrets.local.env` (copy `secrets.local.env.example`) with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. It's git-ignored.
4. **Deploy (Windows):**
   ```powershell
   npx.cmd --yes node@22 node_modules/cf/bin/cf deploy --secrets-file secrets.local.env
   ```
5. Open `https://taadi-pos.<subdomain>.workers.dev/admin`, sign in, and add your first shop.

### Configuration

| Name | File | What |
|---|---|---|
| `VITE_SUPABASE_URL` | `.env.production` (committed) | Supabase Project URL |
| `VITE_SUPABASE_ANON_KEY` | `.env.production` (committed) | The anon/public key. Safe to publish, because RLS protects the data. |
| `VITE_OWNER_PHONE` | `.env.production` | Your WhatsApp number, e.g. `233241234567` |
| `VITE_OWNER_NAME` | `.env.production` | e.g. `Kwame (TaadiPOS)` |
| `SUPABASE_URL` | `secrets.local.env` (**never committed**) | Same Project URL, uploaded as a Worker secret |
| `SUPABASE_SERVICE_ROLE_KEY` | `secrets.local.env` (**never committed**) | The service_role key. **Never** put it in GitHub or in a `VITE_` variable. |

Worker settings (name, SPA routing, `/api/*`, secrets) live in **`cloudflare.config.ts`**.

---

## Developer commands

```bash
npm install            # once
npm run dev            # http://localhost:5173 (demo mode if no .env.local); needs Node 22.23+
npm run typecheck
npm run deploy:win     # = npx.cmd --yes node@22 node_modules/cf/bin/cf deploy --secrets-file secrets.local.env
npx.cmd --yes node@22 node_modules/cf/bin/cf deploy --dry-run --secrets-file secrets.local.env   # build + check only
```

### Folder map

```
src/
  pages/Landing.tsx        public website + lead form
  pages/app/*              the till: Gate (login/PIN/locked), Sell, Products, Sales, Customers, Reports, Settings
  pages/admin/Admin.tsx    your rental control panel
  db/                      local offline database (Dexie), actions, Supabase sync engine, demo seed
  hardware/                ESC/POS receipt builder, printer drivers, barcode scanner
  lib/                     config (plans & prices), session/roles/rent logic, formatting
worker/                              Cloudflare Worker: /api/admin/create-shop (service key stays server-side)
cloudflare.config.ts                 cf CLI config: Worker name, assets/SPA routing, secrets
supabase/migrations/                 database schema, security rules (RLS), sale/stock/rent functions
```

**Change prices or plans** in `src/lib/config.ts` (`PLANS`). The defaults are Starter ₵120, Standard ₵200 and Supermarket ₵350. They are priced just under HilsonPOS, SellarPro and CliqPOS, and you add the cash-collection service on top.

### How the data is kept safe
- Every row carries a `shop_id`. Supabase **Row Level Security** means a shop can only ever read its own data.
- A shop can't extend its own `paid_until` or unlock itself; a database trigger blocks it. Only `admin_record_rent`, run by you, can do that.
- Sales go through `record_sale`, which is idempotent. A sale re-sent after a network cut is never counted twice, and stock decreases atomically.
- Staff PINs are stored as SHA-256 hashes, never as plain text.
