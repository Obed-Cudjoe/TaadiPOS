# TaadiPOS security

Security check done on 30 Nov 2026. Every protection below was tested live: 34 attack tests passed, with 0 failures.

## What protects your shops' money and data

| Layer | Protection |
|---|---|
| **Encryption in transit** | HTTPS only. TLS 1.2/1.3; TLS 1.0/1.1 are refused. `http://` is redirected to `https://`. HSTS tells browsers to never use plain http for 1 year. |
| **Encryption at rest** | Supabase keeps the database and backups encrypted on disk (AES-256). |
| **Sales can't be edited or deleted** | Shop logins can only *read* sales, sale items and stock history. New sales and voids go through checked database functions (`record_sale`, `void_sale`, `adjust_stock`). Nobody can quietly delete a sale to hide cash. |
| **Shops are walled off** | Database Row-Level Security: each shop login sees and changes only its own shop. Functions ignore product IDs from other shops. |
| **Rent lock is enforced by the database** | When rent runs out (after the grace days) or you press **Lock**, the database refuses new sales, stock changes and product edits from that shop. Sales made *before* the lock (e.g. offline) still upload. When you record cash, everything works again at once. Changing the phone's date doesn't help: the till learns the real time from the server. |
| **Visitors (not logged in)** | Can only send the "request a demo" form, with size limits and flood protection. They can't read any table or call any function. |
| **Admin panel** | Password + optional **2-step login** (authenticator app). With 2-step on, the *database* refuses admin access without the 6-digit code, so a stolen password alone is useless. The device slows down repeated wrong passwords. |
| **Staff PINs** | Stored as a slow salted hash (PBKDF2-SHA256, 100 000 rounds). The keypad locks after 5 wrong tries: 30 s, then 1 min, 2 min, up to 15 min. Old PINs upgrade automatically. PINs like 1111 or 1234 are refused for real shops. |
| **Website hardening** | Content-Security-Policy: only TaadiPOS's own code runs, and data can only go to TaadiPOS's database. Also blocks other sites from framing TaadiPOS (clickjacking) and stops content-type sniffing. Camera, microphone (for "say the product name"), USB and Bluetooth are allowed for TaadiPOS only; location and payments are off. |
| **Create-shop API** | Admin only (2-step rule applies). Same-site requests only, rate-limited, every field validated, passwords of 10 or more characters. |
| **Secrets** | The Supabase service key exists only as a Cloudflare secret and in git-ignored files. A scan of the code, the built app and the git history found no leaks. The key in `.env.production` is the *public* anon key, which is safe to publish. |
| **Dependencies** | `npm audit` finds 0 known vulnerabilities in the packages the app ships. |

## Honest limits

- A 4-digit PIN only stops people at the till. Someone who steals an unlocked phone *and* knows how to dig in its storage could guess a PIN. Protect devices with a screen lock, and sign a lost device out by changing the shop's password (admin → the shop's login).
- Sales stored on a device that is offline are only as safe as the device until they upload.

## Optional extra settings (Supabase dashboard → Authentication)

- **Passwords:** minimum length 10, and turn on "leaked password protection" if your plan allows it.
- **Email:** keep "Allow new users to sign up" **off** (it already is).

## For you, the boss

1. Open **/admin** and click the shield in the top bar. Turn on **2-step login** with Google Authenticator. It takes 1 minute.
2. Use a long admin password that you use nowhere else.
3. Don't share the `secrets.local.env` file, and don't put it on GitHub. It's already git-ignored.

## Owner controls & privacy (migration 0005)

- **No admin-known secrets.** "New shop" creates only the login with a random one-time password
  (e.g. `Mango-7391-Kente`). The owner must choose their own password at first sign-in
  (`profiles.must_change_password`), then creates their own PIN. The admin never types a PIN.
- The flag is cleared by `password_changed()` only when the stored bcrypt hash differs from the hash
  saved when the temporary password was issued (`temp_passwords`, unreadable by any API role).
- **Admin "Reset password"** (`/api/admin/reset-password`): platform admin (aal2 rule), same-origin,
  rate-limited. It issues a new one-time password and the owner must change it again.
- **Admin "Delete shop"** (`/api/admin/delete-shop`): needs the shop code typed; cascades all shop data + login.
- **Owner:** Settings → Privacy & security → change password, sign out all other devices
  (`signOut({scope:"others"})`), "Let support see sales details" (`shops.share_details`, which only the shop
  itself can change; enforced by trigger), and download products/sales as CSV.
- Devices signed out remotely return to the login screen; local data and unsent sales are kept.
- Public `/privacy` page + printable rental agreement (Admin → Manage → Print rental agreement).

## Owner protection (migration 0006)

- **Manager switches** (`staff.perms`, set by the owner, all OFF by default): cancel sales, change prices at the till,
  discounts up to a max %, lower stock, change product price/cost, see cost & profit, open the drawer without a sale.
  Cashiers have none of these.
- **"Ask owner"**: a blocked action opens a PIN box. The owner (or a manager trusted with that switch) types their PIN.
  The approver's name is stored with the action. Wrong PINs count towards the same device lock-out as the PIN screen.
- **Activity log** (`audit_log`): append-only. Shops can INSERT and SELECT their own rows only. UPDATE/DELETE are not
  granted, and a trigger also refuses them for direct database access. Rows go only when the whole shop is
  deleted. The server stamps `synced_at` and pulls future `created_at` back to now.
  Logged: voids, price cuts at the till, discounts, product price/cost changes (from → to), stock lowered,
  drawer openings, cash counts (expected / counted / short-over), permission changes.
- **Honest limits**: the permission checks and PIN approval run on the device. Someone with developer tools and
  the shop login could skip them, but the log entry is still written for every action done through the app. Sales
  that were never rung up can't be detected by any POS. The owner should still count stock and cash.
