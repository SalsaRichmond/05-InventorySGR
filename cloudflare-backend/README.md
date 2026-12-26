# Tradición Inventory — Cloudflare Backend (Workers + D1 + R2 + Cron)

100% standalone cloud backend for **Tradición Performer Inventory** — replaces Google Sheets and Google Apps Script completely.

## What's Included
- **Cloudflare D1 (`tradicion-inventory-db`)**: Stores all 1,551 inventory items (`inventory_items`), 36 performer profiles/PINs (`performers`), and daily audit events (`daily_change_log`).
- **Cloudflare R2 (`tradicion-inventory-pics`)**: Stores newly uploaded costume/prop photos and serves them directly at `/images/...`.
- **Cloudflare Worker (`src/index.js`)**: Handles login (`3xxx` PIN = Admin, `2xxx` PIN = Performer), item status/notes updates, single & batch assignments, roster management, and R2 photo uploads.
- **Daily Cron Email Digest (`0 1 * * *` = 8:00 PM EST)**: Automatically emails `rodriguez2113@gmail.com` and `darienl140@gmail.com` once a day listing all changes to `ASSIGN TO`, `Item Status`, and `Performer Notes` grouped by item with who made each change. Sends nothing if no changes occurred that day.

## One-Step Deploy (Windows PowerShell)
Run from the `cloudflare-backend` folder:
```powershell
.\deploy.ps1
```
This script will:
1. Log you into Cloudflare (`wrangler login`) if needed.
2. Create the `tradicion-inventory-db` D1 database and update `wrangler.toml`.
3. Create the `tradicion-inventory-pics` R2 bucket.
4. Load `schema.sql` and `seed.sql` (all 1,551 items and 36 performers) into D1.
5. Deploy the Worker and automatically write your live `https://tradicion-inventory-api.<subdomain>.workers.dev` URL into `../ai_studio_standalone_index.html`.

## Enable Automated Daily Emails (Optional — Free Resend Account)
1. Create a free API key at [resend.com](https://resend.com).
2. Run in `cloudflare-backend`:
   ```powershell
   wrangler secret put RESEND_API_KEY
   ```
3. Paste your key and press Enter. Your daily 8:00 PM digest emails will now send automatically whenever changes are logged.
