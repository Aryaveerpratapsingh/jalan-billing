# Jalan Billing / जालान बिलिंग

Billing, stock, credit (udhaar) and salesman app for Jalan Flour Mills, Upper Bazar dukaan, Ranchi.

- Live app: https://jalanmills-billing.netlify.app (installable on phone / POS)
- Stack: React + Vite (this folder), Supabase (Postgres + Auth, Mumbai), Netlify hosting.
- `npm run build` → real app in `dist/` (Netlify builds this on every push to `main`).
- `npm run build:demo` → single-file demo with the same rules, no server.
- `database/` → every database change in order (01 … 07). Already applied to the live project.
- `tests/` → database rule tests (`run_chain.sh`) and click-through tests of the demo.

Only the publishable Supabase key is in this code. Never commit the secret / service_role key.

## Deploys
Every push to `main` is built and published by Netlify automatically (about a minute).
The repo is public on purpose: the code holds no secrets. Data safety comes from the
database rules (row-level security + permission checks), not from hiding the code.
