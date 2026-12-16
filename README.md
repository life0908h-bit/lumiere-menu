# Lumière Menu — Mobile-First QR Menu & Restaurant Owner Panel

## Customer Experience (Public — Zero Admin Links)
- **Public Directory:** `/`
- **Mobile Menu (Zomato / Editorial / Grid styles, INR `₹`, Today's Special, 2-min Edit/Cancel Timer, Required Name):** `/m/:slug?table=Table+1`

## Restaurant Owner Panel (Given to Each Restaurant Owner)
- **Owner URL:** `/owner/:slug` (or `/owner/:slug?code=PASSCODE`)
  - Roast & Crumb Café: `/owner/roast-and-crumb` (Passcode: `ROAST2026`)
  - Saffron & Stone Kitchen: `/owner/saffron-and-stone` (Passcode: `SAFFRON2026`)
  - Nocturne Rooftop & Grill: `/owner/nocturne-rooftop` (Passcode: `NOCTURNE2026`)

## Master Creator Studio (Hidden from Public)
- **URL:** `/admin`
- **Default Master Passcode:** `lumiere2026` (override with `ADMIN_PASSCODE` env var)

## Commands
```bash
npm install
npm run dev     # Vite (5173) + API (4000)
npm run build   # Build production bundle
npm start       # Serve production app + API on 4000
npm test        # Run integration tests
```
