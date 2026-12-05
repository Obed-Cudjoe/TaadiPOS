# Deploying TaadiPOS: GitHub Desktop + Cloudflare (`cf` CLI) + Supabase

TaadiPOS deploys as **one Cloudflare Worker with static assets**:
- the React app (website, till, owner panel, `/admin`) is served from Cloudflare's edge;
- the small Worker in `worker/` only handles `/api/*` (creating shop logins with the secret Supabase key).

Config lives in **`cloudflare.config.ts`**. There is no `wrangler.toml` and no Pages project.

---

> ## ✅ Already done for you (28 Nov 2026)
> - Supabase project **TaadiPOS** created: ref `lecbspezjtqrfigsxabp`, region eu-west-1 (Ireland), free plan.
> - Full schema applied: 13 tables with Row Level Security, plus the sale, stock and rent functions. Public sign-up is **disabled**.
> - Project converted to the `cf` CLI (`cf` 1.0.0-rc.6 + `@cloudflare/vite-plugin` 2.0.0-rc.6, Vite 7).
> - Tested: `cf build`, `cf deploy --dry-run --secrets-file secrets.local.env`, and a real "create shop" call through the Worker against Supabase (test data removed).

---

## Files you need to know

| File | In GitHub? | What it is |
|---|---|---|
| `cloudflare.config.ts` | ✅ yes | Worker name `taadi-pos`, SPA routing, `/api/*` → Worker, the 2 secrets it needs |
| `worker/index.ts`, `worker/create-shop.ts` | ✅ yes | The server code (`/api/admin/create-shop`, `/api/health`) |
| `.env.production` | ✅ yes | **Public** values baked into the app at build time: Supabase URL, anon key, your WhatsApp number and name. Safe to publish, because RLS protects the data. |
| `secrets.local.env` | ❌ **never** | `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`. Uploaded as Worker secrets on every deploy. |
| `secrets.local.env.example` | ✅ yes | Template for the file above |
| `.env.local`, `.dev.vars` | ❌ never | Only for local development |

All the ❌ files are already in `.gitignore`, so GitHub Desktop won't even show them.

---

## 1. One-time setup on your Windows PC

1. Clone or pull the repo with **GitHub Desktop**, then open the folder in a terminal (GitHub Desktop: **Repository → Open in Command Prompt / PowerShell**).
2. Install the packages:
   ```powershell
   npm install
   ```
3. **Create `secrets.local.env`** in the project folder (next to `package.json`). Copy `secrets.local.env.example` and fill in:
   ```
   SUPABASE_URL=https://lecbspezjtqrfigsxabp.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<service_role key>
   ```
   Where to find the key: Supabase dashboard → **TaadiPOS → Project Settings → API Keys → Legacy API keys → `service_role` → Reveal**.
   (The filled-in file also sits in the Arena workspace, so you can download it from there.)
   > If the key contains a `$`, write it as `\$`. The cf CLI expands `$VARS` in dotenv files.
4. Make sure you're logged in to Cloudflare (you've done this before):
   ```powershell
   npx.cmd --yes node@22 node_modules/cf/bin/cf auth login
   ```

## 2. Deploy

```powershell
npx.cmd --yes node@22 node_modules/cf/bin/cf deploy --secrets-file secrets.local.env
```

This one command:
1. runs `vite build`, which builds the React app and the Worker into `.cloudflare/output/`;
2. uploads the Worker `taadi-pos` plus its static files;
3. uploads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as **secrets**.

The first deploy prints your URL, e.g. `https://taadi-pos.<your-subdomain>.workers.dev`.

To check that it works, open `https://…workers.dev/api/health`. It should show `{"ok":true,"app":"TaadiPOS","secrets":true}`.
If it shows `"secrets":false`, the secrets file wasn't picked up: check the file name and that you ran the command from the project folder.

**Shortcut:** `npm run deploy:win` runs the same command.

To test the build without uploading anything, add `--dry-run`.

## 3. Your normal routine

1. Make changes.
2. **GitHub Desktop** → write a summary → **Commit to main** → **Push origin**. This backs up your code.
3. Run the deploy command from step 2. This puts the changes live.

GitHub and Cloudflare aren't connected, so pushing alone does **not** deploy. Always run the deploy command.

---

## 4. Make yourself the admin (once)

Option A: send your email address in the chat and it will be set up for you.

Option B, by hand:
1. Supabase → **Authentication → Users → Add user → Create new user**. Enter your email and a strong password, and tick "Auto confirm".
2. Supabase → **SQL Editor**, then run:
   ```sql
   insert into platform_admins (user_id)
   select id from auth.users where email = 'YOUR-EMAIL@example.com';
   ```

## 5. After the first deploy (once)

Supabase → **Authentication → URL Configuration**:
- set **Site URL** to your live address (the workers.dev URL or your domain);
- add the same address under **Redirect URLs**.

## 6. First shop

1. Open `https://<your-url>/admin` and sign in.
2. Click **New shop** and fill in:
   - shop name and code (e.g. `MKC01`), area, owner, phone, plan, and trial days;
   - a **login email** (it doesn't need to be a real inbox) and a password;
   - the owner's **4-digit PIN**.
3. On the shop's phone or tablet, open `https://<your-url>/app` in **Chrome**, sign in, then enter the PIN. In Chrome's menu, choose **Install app** so it opens full-screen.
4. Each month: collect the cash, then go to **/admin → Record cash**.

### Showing TaadiPOS to a new shop
Open **`https://<your-url>/demo`** on **your own** phone. It's a full sample shop (Auntie Esi Provisions) with products and two weeks of sales. Demo PINs: Owner 1234, Manager 2222, Cashier 0000.
- The demo is **not** on the shop login screen, so staff at real shops can't open it by accident.
- On a device that's signed in to a real shop, `/demo` refuses to open, so it can't wipe that shop's till. The till unlocks or extends itself on its next sync.

> **Free-tier note:** Supabase pauses free projects after about 7 days with **zero** activity. Shops using the till daily keep it awake. If it ever pauses, click **Restore** in the dashboard. The tills keep selling offline and upload everything afterwards.

## 7. Custom domain (optional)

1. Add the domain to your Cloudflare account (e.g. `taadipos.com`).
2. In `cloudflare.config.ts`, add `domains: ["taadipos.com"]` inside `worker: { … }`, then deploy again.
3. Update the canonical and `og:` URLs in `index.html` and `public/sitemap.xml`. Then update the Supabase Site URL (section 5).

## 8. Changing your WhatsApp number or name

Edit `VITE_OWNER_PHONE` and `VITE_OWNER_NAME` in **`.env.production`**, commit in GitHub Desktop, then deploy. These values are baked in at build time.

## 9. Local development

```powershell
npm install
copy secrets.local.env .dev.vars          # local dev reads secrets from .dev.vars
npx.cmd --yes node@22 node_modules/cf/bin/cf dev
```
This opens http://localhost:5173 with the real Worker running in Cloudflare's local runtime.
- Without a `.env.local` file, the app runs in **Demo mode** (data stays in the browser). Local dev does not read `.env.production`.
- To work with the real database, `copy .env.production .env.local`.

> The cf CLI needs Node 22.23 or newer. The `npx.cmd --yes node@22 …` prefix handles that, so you don't need to upgrade Node on your PC.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `cf` says the Node version is too old | Keep the `npx.cmd --yes node@22` prefix exactly as shown. |
| `/api/health` shows `"secrets":false` or "Server not configured" | Redeploy with `--secrets-file secrets.local.env` from the project folder. Check that both keys are spelt correctly in the file. |
| "New shop" fails with a 404 | `/api/*` isn't reaching the Worker. Check that `runWorkerFirst: ["/api/*"]` is still in `cloudflare.config.ts`. |
| "This account is not a platform admin" | Run the `insert into platform_admins …` SQL with your exact email. |
| Page refresh on `/app/...` gives a 404 | The last lines of `worker/index.ts` send page links to the app. Keep them, and keep `runWorkerFirst: ["/*", "!/assets/*"]`. (`notFoundHandling` is `"none"` on purpose: a missing file must say 404, never return the home page.) |
| Blank page on one computer after an update | Usually fixes itself: TaadiPOS downloads fresh files and reloads, or shows **"TaadiPOS didn't open → Try again"**. If it stays blank, close every TaadiPOS tab and open it again. Still blank? Press **Ctrl + Shift + R**. Don't use "Clear site data" on a till: that signs the till out and deletes sales that haven't synced yet. |
| Avoid problems during a deploy | Deploy when shops are quiet (early morning or late evening). Open tills switch to the new version by themselves at a safe moment. |
| Shop login says "not linked to a shop" | That login was made by hand. Create shops with **/admin → New shop**. |
| Phone with no internet showed "This device was signed out" (old versions) | Fixed: a phone with no internet now opens straight to the PIN screen, however long it has been offline. After this update, phones that already showed that message go back to the PIN screen by themselves, with no password needed. "Signed out" now only appears when the login was really cancelled (password changed, or "Sign out all other devices"). |
| Till still says rent is due after you paid | On the till, tap the **sync pill**, or tap "I have paid — check again". |
| See live server errors | `npx.cmd wrangler tail taadi-pos` (the cf CLI has no log tail yet). |
