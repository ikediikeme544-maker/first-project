# KOUTOR — Culture to the Streets

3D Nigerian heritage streetwear store, interactive garment showcase, Admin portal (`/admin.html`), and Paystack checkout backend.

## Pages
- `index.html` — 3D Eagle Crest hero, interactive 3D garment atelier, Nigerian cultural pillars, crest anatomy, bag & Paystack checkout.
- `admin.html` — Admin portal to add/edit/delete products, upload garment photos, manage customer orders, and configure Paystack & backend settings.

## Connecting Your Real Backend + Paystack

### Option A: Node Backend (`server/server.js`)
1. Copy `server/.env.example` to your server environment and set:
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET`
   - `PAYSTACK_PUBLIC_KEY` (`pk_test_...` or `pk_live_...`)
   - `PAYSTACK_SECRET_KEY` (`sk_test_...` or `sk_live_...`)
2. Start the server (Node 18+ required, zero external npm installs needed):
   ```bash
   cd server
   PAYSTACK_PUBLIC_KEY=pk_test_xxx PAYSTACK_SECRET_KEY=sk_test_xxx ADMIN_PASSWORD=yourpass node server.js
   ```
3. In `admin.html` -> **Store & Paystack Settings**, enter your deployed Backend API URL (or open `http://localhost:4000/admin.html` directly).

### Option B: Supabase + Paystack Edge Function
1. Run `supabase/schema.sql` in your Supabase SQL Editor.
2. Deploy `supabase/functions/verify-paystack/index.ts` and set `PAYSTACK_SECRET_KEY`.
3. Create an admin user in **Supabase Auth -> Users**.
4. In `admin.html` -> **Store & Paystack Settings**, save your Supabase Project URL, Anon Key, and Paystack Public Key (`pk_...`).
