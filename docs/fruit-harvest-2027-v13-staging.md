# Fruit Harvest 2027 — V13 staging (not released)

The approved source is Fruit_Harvest_2027_Preview_v13.html (600,610 bytes).
This PR stages server rules, authenticated API routes and atomic wallet/receipt persistence. The API is disabled unless SPARKS_FRUIT_HARVEST_2027_ENABLED=1 and the existing Supabase gates permit it. Do not merge or enable until the exact V13 renderer is imported, integrated and end-to-end tests pass.

## Confirmed behavior
- One continuous 3D orchard, 13 crops and 149 individually identified fruit objects.
- Asia/Bangkok: starts 2027-01-01; rounds may start 14:00–16:00.
- 3 rounds/day, 30s/round, max 8 each; 24 total. Collect across rounds, one sale.
- Each round generates and locks a per-crop rate from the V13 market-reference
  ranges (not a live market feed). A consecutive rate for the same crop changes.
- Quality: good 70%, bruised 20%, rotten 10%; only good fruit is paid.
- Floor gross after summing exact gram x rate/1000, floor 7% tax, net cap 1500.
- Receipt columns: Round | Fruit | kg | Sparks/kg | Value.
- Geist + Noto Sans Thai from src/index.css.
- Automatically issue and retain the receipt for the authenticated user only.

## Required integration before release
1. Import the exact V13 renderer/art, remove demo user switch, reset, local wallet
   and client-owned payout. Keep the approved visual design. Preserve server
   selected fruit IDs/quality/weight, prices and timers across reconnects.
2. Wire server-owned state into existing /api/sparks-admin, authenticate with
   authorizeRewardUser, enforce Supabase-only and existing pause/read-only gates.
   Store daily state privately under the authenticated wallet. Never accept a
   client-provided total, weight, quality, rate, user or receipt ownership.
3. Implement atomic optimistic transaction (wallet balance, annual earned, total
   earned, stable receipt ID and ledger record), idempotent retries, per-user
   history retrieval. No points until the transaction commits. Test concurrency,
   interrupted request, multiple devices, maintenance and year rollover.
4. Verify actual renderer coordinates against the manifest; test visible
   picking and collisions throughout the orchard. The coarse movement check
   is not full anti-cheat; enforce time and input limits server-side.
5. Define handling of incomplete rounds at 16:00 (no automatic partial award
   approved); no new round after close, allow completing an already-started
   round and same-day sale only after all 3 rounds.
6. Run local/CI and authenticated staging E2E before enabling live writes;
   verify production slot and existing mining end-date separately. No new
   serverless function needed. No real wallet changes or feature switch in this PR.

## Staged service
- API actions: harvest-2027-state/start/pick/finish/sell/history/receipt, via the existing authenticated sparks-admin endpoint. Request day and round enforce stale-action protection. History is owned by verified actor, never targetUsername.
- Daily progress is stored in the existing wallet document; immutable receipt is stored under its existing history collection in the same atomic commit as balance, lifetime/annual earned and receipt-day index. No new database root or schema, no additional function. Read-only history pagination uses an exclusive beforeDay cursor. All rewards computed on server. A same-day sale can complete after 16:00 if all three rounds are complete. No automatic payment for fewer than three rounds; unsold state is not carried into the next day.
- Regression fixture covers failed commit, lost response retry, ownership, cross-day history, stale requests, expired round, and integer ledger updates. No live wallet writes or flag changes.

## Exact renderer imported
The original V13 SHA-256 is fff2d5b9329bcfa8408c0a0ef71d80eaafad6e55b7f71fa2acf15e6d3a544119. The connected renderer preserves the original geometry, texture/image assets and CSS; it replaces demo actions with an authenticated parent frame transport. Frontend VITE_SPARKS_FRUIT_HARVEST_2027_ENABLED and backend SPARKS_FRUIT_HARVEST_2027_ENABLED must both be enabled after release validation. No flag enabled in this draft. The QA Sparks Overview and Mini Games use the authenticated account; history accessible outside the round window. Authenticated real-database E2E and staging browser validation still required before production.
