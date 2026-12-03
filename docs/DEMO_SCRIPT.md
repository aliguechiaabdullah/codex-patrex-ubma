# Patrex — 7-Minute Jury Demo Script

**Default Demo Password (Dev Only)**: `Patrex2026!`

## Minute 0–1: Sign-in, Brand & Trilingual RTL Switch
1. Open `http://localhost:3000/login` (French default). Point out the geometric floor-plan **Patrex** logo.
2. Switch language `FR → EN → AR` to show instant RTL layout without losing context, then switch back to `FR`.
3. Sign in as **Teacher** (`teacher@patrex.local`).

## Minute 1–2: Room Search & Booking Confirmation (M1 + M2)
1. Go to **Salles** (`/rooms`). Filter: `Min Capacity = 40`, Equipment `Vidéoprojecteur`, Date = tomorrow, `09:00–11:00`, check **Disponibles sur le créneau**.
2. Click **Réserver cette salle** on `A1-101` (`REGULAR_CLASS`, 40 people) and submit.
3. Because `REGULAR_CLASS` is auto-approved (configurable by Rectorate), it immediately confirms and generates a **QR Access Pass**.

## Minute 2–3: Student Conflict & 3+ Compatible Alternatives (M2)
1. Sign out and sign in as **Student** (`student@patrex.local`).
2. Try to book `A1-101` tomorrow `09:00–11:00` as `FREE_USE` (30 people, projector).
3. Show the **409 Conflict** banner listing **3+ compatible alternatives** (`A1-102`, `A1-103`, `A1-104`, or another time slot). Click **Choisir cette alternative**, verify live recheck (`Créneau libre`), and submit.

## Minute 3–4: Priority Arbitration & Live Cross-Session Calendar (M2 + M3)
1. Open a **second browser window/tab** on `/calendar` (Week view) showing `Temps réel actif (SSE)`.
2. Sign in as **Teacher** (`teacher@patrex.local`) in window 1 and request an **EXAM** in `C1-201` tomorrow `10:00–12:00` (which overlaps a seeded confirmed `MEETING` from Mechanical Engineering).
3. Show that it does **not** silently cancel the meeting — it starts **Faculty Arbitration**.
4. Sign in as **Faculty** (`faculty@patrex.local`), open **Arbitrage** (`/arbitration`), and click **Approuver le déplacement**.
5. Point to window 2's `/calendar`: the confirmed exam appears automatically without refreshing, and the displaced meeting owner receives an in-app notification + captured email in `http://localhost:8025`!

## Minute 4–5: Mobile 360px Fault Report & ATS Scheduling (M4)
1. Resize browser to **360px** mobile width, sign in as **Student** (`student@patrex.local`), open `/maintenance/report`.
2. Select room `A1-102`, enter "Climatiseur en panne", attach a photo, set urgency `HIGH`, and submit -> show instant ticket receipt (`TCK-2026-...`).
3. Sign in as **ATS Staff** (`ats@patrex.local`), open the ticket, schedule a repair window overlapping an existing booking, assign provider + quote. Show the blocked window, flagged affected reservation, notification, and suggested alternatives.

## Minute 5–6: R2 / R6 External Integration API (M5)
1. Open **Intégrations R2/R6** (`/integrations`) or run `npm run client:r2r6`.
2. Query `GET /api/v1/rooms/availability` on `C1-102` (returns `MAINTENANCE`) and create an `R6` event on `AMPHI-B` idempotently. Show the new event immediately on `/calendar`.

## Minute 6–7: Bonus Modules & Trilingual Arabic RTL (M6–M9)
1. **Recurrence & QR (M6)**: Show `/reservations/recurrence` partial-success preview and `/verify/[token]` live QR validation.
2. **Reports (M7)**: Open `/reports`, show real DB occupancy & peak hours, export CSV and Arabic PDF (`?locale=ar`).
3. **Property & Contracts (M8–M9)**: Show `/property` hierarchy + PDF plan download, `/contracts` due inspection reminders & cumulative room costs, and the **Local R7 Budget Mock** decision on a maintenance ticket.
4. Switch to **Arabic (`AR`)** on `/rooms`, `/calendar`, and `/maintenance/report` to verify crisp RTL layout!
