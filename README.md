# Freight Estimator — MEL Supply

Kills the gap between an item's **actual weight** and its **billable weight** —
parcel dimensional weight or LTL freight class — *before* the item gets listed,
so freight is priced correctly and stops eating margin silently.

Two modes:

- **Parcel** — dimensional weight (`ceil(L×W×H / divisor)`), billable weight,
  side-by-side actual vs. DIM with the billed number flagged.
- **LTL Freight** — cubic feet, density (pcf), NMFC freight class, CWT-based
  cost, accessorial add-ons.

Plus a **margin-protection** panel: enter sale price + cost, see margin after
freight, and get the exact dollar amount to add to the listing when freight
eats too much.

All outputs are **estimates**, not binding carrier quotes.

## Stack

Vite + React 18 + Tailwind CSS 3 + lucide-react. 100% client-side — no backend,
no API keys. All rate assumptions are editable in the UI (and seeded from
defaults at the top of `src/FreightEstimator.jsx`).

## Run locally

```bash
npm install
npm run dev
```

## Build

```bash
npm run build      # outputs to /dist
npm run preview    # serve the production build locally
```

## Deploy (Vercel)

Vercel auto-detects Vite. No config needed.

- **Framework preset:** Vite
- **Build command:** `npm run build`
- **Output directory:** `dist`

Push to GitHub, import the repo in Vercel, deploy. Or run `vercel` from the
project root with the CLI.

## ⚠️ Before this goes live — calibrate the rates

The default rate tables are **sane placeholders, not your carrier deals.** Pull
one real parcel invoice and one real LTL BOL, back into the actual `$/lb` and
`$/CWT`, and enter them in the **Rate Assumptions** panel. That moves the output
from directional to dead-on.

## Phase 2 (not built — upgrade path)

Swap the deterministic rate tables for live rates via an aggregator (EasyPost or
Shippo). Route every call through a serverless proxy (e.g. a Vercel `/api`
route) that holds the carrier API key **server-side** so it never ships to the
client. Keep this client-side estimator as the instant-fallback sanity check.
