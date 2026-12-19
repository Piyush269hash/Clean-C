# Clean C — Testing Guide

## Running Automated Tests

From the project root, one command runs both suites and fails if either fails:

```powershell
cd "c:\Users\piyus\OneDrive\Desktop\Clean C\clean-c"
npm test
```

Individual suites:

```powershell
npm --prefix backend test
npm --prefix frontend test
```

## Test Coverage Summary

1. **Unit Tests (`tests/pricing.test.ts` — 6 tests)**
   - Only Iron subtotal + 0–10 min booking fee (₹40)
   - Wash + Iron Combo 20% discount rounded UP (`Math.ceil`)
   - Booking fee tiers (₹40 / ₹80 / ₹120) and automatic waiver when > 20 clothes
   - Owner-approved ₹150 booking fee for ETA > 30 minutes
   - Excluded garment rejection (`Shoes`, `Blankets`, `Carpets`, `Undergarments`)
   - Hand Wash blocked until admin enables & configures rates

2. **Unit Tests (`tests/stateMachineAndRefund.test.ts` — 5 tests)**
   - Valid & invalid order state transitions
   - Refund state-machine transitions, including direct `PROCESSED` refusal
   - Over-refund amount guard
   - Cancellation refund rules (before dispatch = full refund; after dispatch = booking fee retained; customer unavailable = no automatic refund)
   - Damage compensation (50% of wash/iron component with proportional combo discount allocation)

3. **Frontend Unit Tests (`frontend/src/lib/api.test.ts` — 3 tests)**
   - No `Authorization` header is ever sent, even with a stale token left in storage
   - `credentials: 'include'` on every request so the HttpOnly cookie session is attached
   - `ApiError` carries `status`, `code`, and `message` from the API error envelope
   
   Frontend tests run in a Node environment against pure modules. There is no jsdom, React Testing Library, or Playwright dependency in this project, so no DOM or browser test is claimed here.

4. **Business Rule Tests (`tests/businessRules.test.ts` — 4 tests)**
   - ETA > 30 minutes uses the owner-approved ₹150 fee
   - Unresolved rules are `null`/`ADMIN_REVIEW`, not invented values
   - Both policy windows remain documented without being reconciled
   - Every unresolved decision carries a `DEPLOYMENT.md#4` reference

5. **Security Configuration Tests (`tests/securityConfig.test.ts` — 4 tests)**
   - A development fallback keeps local setup frictionless
   - A strong production secret is accepted
   - Production refuses to start without a secret or with a blank one
   - Production refuses the dev fallback and any secret shorter than 32 characters

6. **Webhook Signature Tests (`tests/webhookSignature.test.ts` — 2 tests)**
   - HMAC is computed over the exact received bytes, so a re-serialized body produces a different signature
   - A `Buffer` and the identical string produce the same digest

7. **Pair Assignment Rules (`tests/assignment.test.ts` — 8 tests)**
   - Rejects a pair rostered for a different service date (`PAIR_SERVICE_DATE_MISMATCH`)
   - Rejects a pair at its daily capacity ceiling (`PAIR_AT_CAPACITY`)
   - Rejects a pair inside its post-job cooldown (`PAIR_IN_COOLDOWN`)
   - Rejects an unavailable pair, requires a reason for any override (`OVERRIDE_REASON_REQUIRED`), and writes an audit row when overridden
   - Rejects an order address in a disabled service area (`SERVICE_AREA_DISABLED`)
   - Rejects an order that is not in an assignable status (`ORDER_NOT_ASSIGNABLE`)
   - Is idempotent when the same pair is assigned twice (load stays 1, one active assignment)
   - Releases the previous pair's capacity and keeps exactly one active assignment when reassigned

   These run against the local dev database and create isolated orders/pairs, cleaned up in `afterAll`.

8. **Refund Execution (`tests/refundExecution.test.ts` — 5 tests)**
   - Full mock refund moves the refund, payment, and order to `PROCESSED`/`REFUNDED` and writes an audit row
   - A second execution of the same refund is refused (`REFUND_NOT_EXECUTABLE`)
   - A partial refund leaves the payment `CAPTURED` and the order status unchanged
   - A live payment without Razorpay keys fails safely as `REFUND_NOT_CONFIGURED`, leaving the refund `FAILED` and the payment untouched
   - Direct `PROCESSED` updates are blocked (`REFUND_REQUIRES_EXECUTION`) and invalid transitions are rejected (`INVALID_REFUND_TRANSITION`)

   `tests/stateMachineAndRefund.test.ts` also covers the refund transition table and the over-refund amount guard. Live Razorpay refunds are **not** sandbox-verified; only mock execution and the safe fallback are tested.

9. **Admin Pricing Honesty (`tests/adminPricing.test.ts` — 4 tests)**
   - The pricing endpoint returns the resolved policy actually applied (ETA >30 fee ₹150, no distance surcharge, pending window reconciliation, unresolved decisions)
   - Hand wash cannot be enabled while an active garment lacks a positive hand-wash price (`HAND_WASH_PRICES_MISSING`)
   - With every active garment priced, hand wash enables, and an enabled hand wash refuses removal of a live price (`HAND_WASH_ENABLED_REQUIRES_PRICES`)
   - Negative prices are rejected (`VALIDATION_ERROR`) without changing the stored value, and unknown config keys are rejected (`UNKNOWN_PRICING_KEY`)

10. **Integration & Concurrency Tests (`tests/integration.test.ts` — 8 tests)**
   - HttpOnly cookie authentication works and a validly signed bearer-only request is rejected with `401`
   - Logout clears the session cookie and the same agent is unauthenticated afterwards
   - Content-Security-Policy is deny-by-default with no `unsafe-inline` or `unsafe-eval`
   - RBAC enforcement (customer blocked from admin endpoints)
   - Unsupported Jaipur pincode blocked on address creation
   - Idempotent order creation + full end-to-end lifecycle (Customer -> Mock Payment -> Admin Assign -> Driver En Route/Arrived -> Washer OTP/Start/Verify Garments/Complete)
   - Concurrent Instant Iron pair reservation (2 simultaneous requests -> 1 succeeds `200`, 1 fails `409 Conflict`)
   - Razorpay webhook ingestion: unsigned request rejected, amount mismatch rejected without capture, raw payload persisted, and a replayed webhook does not duplicate status history, OTP or notification records

## Test Isolation

The integration suite runs against the local dev SQLite database (`backend/prisma/dev.db`), not a separate test database. The seed upserts rather than truncating, so `beforeAll` calls `tests/helpers/resetTestData.ts` to delete the seeded customer's previous orders (and their dependents: payments, refunds, revisions, assignments, status history, OTPs, reviews, complaints, issues, GPS pings and related notifications) and to reset pair load/reservations. This keeps repeated runs green even though time slots have a finite capacity.

Cleanup is scoped to the seeded customer (`+919876543210`); other manual data is left alone. Running `npm --prefix backend test` repeatedly should therefore be safe without reseeding.

## Release Gate (last run: 2026-12-02)

| Check | Command | Result |
| --- | --- | --- |
| Backend type check | `npm --prefix backend run typecheck` | PASS (0 errors) |
| Frontend type check + build | `npm --prefix frontend run build` | PASS (Vite production build) |
| Backend build | `npm --prefix backend run build` | PASS |
| Full test suite | `npm test` (root) | PASS — backend 9 files / 46 tests, frontend 1 file / 3 tests |
| Repeat run (isolation) | `npm --prefix backend test` twice | PASS both times |
| Secret scan | `Select-String` over `backend/src` + `frontend/src` for key/secret patterns | PASS — no matches |
| `console.log` scan | same scope | Only `backend/src/lib/logger.ts` (structured JSON logging) |
| Frontend dependency audit | `npm --prefix frontend audit --omit=dev` | 0 vulnerabilities |

### Known dependency advisories

- `zod` was upgraded from 3.25.76 to 4.6.7 to clear GHSA-mrhx-c7xc-m3w5 (memory exhaustion while validating oversized constrained collections). Type checking and all 46 backend tests pass on Zod 4. Request bodies are additionally capped at 1 MB and the API is rate-limited.
- The remaining backend audit findings (`deepmerge-ts`, `effect`, and the Prisma CLI chain) are reachable only through the Prisma CLI, which is a dev/optional peer dependency (`@prisma/client` lists `prisma` as an optional peer). The shipped server (`dist/server.js`) imports `@prisma/client` only, not `@prisma/config`. Upgrading to Prisma 7 is a separate breaking migration and was not attempted here.
- The `vitest`/`tinypool` advisory is dev-only test tooling and is not part of a production deployment.

These were not exploitable in the tested runtime path, but re-run `npm audit` before deploying and upgrade Prisma when the 6.x line reaches an unaffected patch.

## Target Acceptance

No browser/E2E automation exists in this repository, and no staging or production environment was accessed. All results above are local build/type/test/static checks. Live Razorpay webhooks and refunds remain **not sandbox-verified**.
