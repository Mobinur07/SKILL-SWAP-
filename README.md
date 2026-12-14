# SkillSwap — Peer Skill Exchange & Time-Credit Platform

SkillSwap is a responsive, zero-dependency web application where students teach and learn using **time credits** instead of money. All state persists in `localStorage` across page refreshes, requires no login, and includes a live demo member switcher.

## Live Architecture & Modules

- **`seed.js`** — Demo members (`Aarav Mehta`, `Maya Lin`, `Liam Vance`, `Sofia Patel`), 14 pre-seeded skill offers across 5 categories (`Programming`, `Design`, `Languages`, `Music`, `Academics`), relative 7-day slots, and baseline bookings/ledger entries.
- **`domain.js`** — Single source of truth for all state mutations, `localStorage` persistence, credit ledger calculations (`10 starting credits + sum of ledger entries`), booking validations, 2-hour cancellation refund policy, single-use ratings, and mentor completion payouts.
- **`app.js`** — UI controller across all 5 modules:
  1. **Skill Marketplace** — Simultaneous live search, category filter, level filter, and sorting, plus category-based recommendations.
  2. **Session Booking** — 7-day slot picker enforcing all 5 booking blocks (insufficient credits, past/taken slot, max 3 active bookings, overlapping time slot, own offer).
  3. **Credit Wallet** — Real-time balance, auditable `booking` / `refund` / `earning` ledger, and CSV export.
  4. **My Sessions** — Status filtering, calendar view, 2-hour refund rule (`>= 2h` 100% refund, `< 2h` 50% rounded-down refund), and 1–5 star ratings on completed sessions.
  5. **Mentor Desk** — Create new skill offers, view bookings sorted by start time, mark started sessions completed, and view the Top Mentors leaderboard.
- **`index.html` & `styles.css`** — Responsive layout with light/dark mode and a **Reset Demo Data** action.

## Running Locally

Open `index.html` directly in your browser, or start a local static server:

```bash
python3 -m http.server 8765
```
