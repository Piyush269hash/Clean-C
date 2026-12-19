# Clean C — Development Log

## Phase 1: Foundation & Architecture
- Inspected existing workspace (`ECC/` skills library and `mapbox_ETA_/` local ETA lab). Both preserved untouched.
- Scaffolded `clean-c/backend` (Express + TypeScript + Prisma + Zod + Helmet + Rate Limit) and `clean-c/frontend` (React + Vite + Tailwind CSS v4).
- Designed and pushed 26-table relational Prisma schema (`User`, `CustomerProfile`, `EmployeeProfile`, `ServiceArea`, `Address`, `DriverWasherPair`, `EmployeeAttendance`, `EmployeeAvailability`, `GarmentCategory`, `PricingConfiguration`, `TimeSlot`, `Order`, `OrderItem`, `OrderRevision`, `OrderAssignment`, `OrderStatusHistory`, `OtpRecord`, `Payment`, `Refund`, `CustomerReview`, `Complaint`, `EmployeeIssue`, `GpsLocationUpdate`, `Notification`, `AdminConfiguration`, `AuditLog`).
- Seeded all 17 garment categories, 4 excluded garments, 8 Jaipur service areas, 10 AM–6 PM slots (with 12 PM–1 PM lunch break), and dev accounts.

## Phase 2: Customer Application
- Built mobile-first English customer UI: Login (OTP), Home, 4-step Booking Flow (Service, Garments, Address & Schedule/Instant Iron, Summary & Payment), Orders, Order Detail (7-step live timeline, extra garment approval, cancellation, review, complaint), Profile, and Support.

## Phase 3: Admin Dashboard
- Built desktop-first Admin Dashboard with 14 live KPIs, Orders management + pair assignment + status override with mandatory audit logging, Employee management, Pair management (double-assignment prevention), Live Map overview, Pricing Config (including Hand Wash toggle), Customers, Reviews, Complaints, Payments/Refunds, Service Areas, Slots, Attendance, Audit Logs, and Settings.

## Phases 4 & 5: Driver Bhaiya & Washer Aunty Applications
- Built mobile-first Simple Hindi interfaces for Driver Bhaiya (`/driver`) and Washer Aunty (`/washer`) with strict pair-level access control, Google Maps external navigation link, Arrival OTP verification, garment quantity verification, extra-clothes request, and emergency alerts.

## Phases 6–11: State Machine, Instant Iron, Maps, Payments, Areas, Notifications
- Centralized order state machine (`ALLOWED_ORDER_TRANSITIONS`) with full `OrderStatusHistory`.
- Instant Iron 7-minute atomic pair reservation (`updateMany` conditional lock) + 10-minute cooldown + concurrency test.
- Replaceable `mapsAdapter` (honest `NOT_CONFIGURED` fallback when Google Maps key is absent) and `paymentAdapter` (Razorpay + `DEV_MOCK_PAYMENT` strictly disabled in production).

## Phases 12–14: Security, QA & Deployment Prep
- Verified backend TypeScript (`tsc --noEmit`), backend Vitest suite (13/13 tests passing), and frontend production build (`tsc && vite build`).
- Authored `TESTING.md`, `DEPLOYMENT.md`, and `.env.example`.

## Remediation Phase 1: Test Gate Integrity
- Observed RED: root `npm test` passed backend (13/13) then exited 1 because `frontend` had no test files.
- Added `frontend/vitest.config.ts` (Node environment, `src/**/*.test.{ts,tsx}`).
- Added `frontend/src/lib/api.test.ts` with 4 characterization tests for `apiFetch`.
- Observed GREEN: `npm test` → backend 3 files / 13 tests passed, frontend 1 file / 4 tests passed, exit 0.
- `npm --prefix frontend run typecheck` passes.

## Remediation Phase 2: Prisma Migration Baseline
- Observed RED: `npx prisma migrate status` failed with "no migration found" because the schema had only ever been created with `db push`.
- Backed up `backend/prisma/dev.db` to `dev.db.bak`.
- Generated `prisma/migrations/20260101000000_init/migration.sql` from the current schema with `prisma migrate diff --from-empty`.
- Added `prisma/migrations/migration_lock.toml` (`provider = "sqlite"`) and marked the baseline applied with `prisma migrate resolve --applied`.
- Observed GREEN on the existing DB: `Database schema is up to date!`
- Observed GREEN on a fresh DB: `DATABASE_URL="file:./fresh-check.db" npx prisma migrate deploy` applied the migration and reported up to date.
- Added `db:migrate:deploy` and `db:migrate:status` scripts; updated `README.md`, `DEPLOYMENT.md`, and `.gitignore`.

## Remediation Phase 3: Business-Rule Reconciliation
- Owner decision: keep the ₹150 ETA > 30 minute booking fee and update docs. No pricing behaviour changed.
- Replaced the misleading "Finalized business decisions" block with an explicit `PricingConfig` type.
- `distanceSurchargePerKm` is now `null` and its false "compiled into booking fee" comment is removed. No runtime surcharge is applied.
- `lostClothesCompensationPolicy` is now `ADMIN_REVIEW` (previously an unused `CLOTH_VALUE_100_PERCENT`).
- Added `POLICY_WINDOW_RECONCILIATION = 'PENDING_OWNER_APPROVAL'` and `UNRESOLVED_OWNER_DECISIONS` with `DEPLOYMENT.md#4` references.
- Added `tests/businessRules.test.ts` (4 tests) covering the approved fee and pending decisions.
- Re-seeded the local DB so pricing rows reflect the new defaults.
- Observed GREEN: backend 4 files / 17 tests passed; `tsc --noEmit` passes.
- Updated `TESTING.md`, `DEPLOYMENT.md`, and `README.md`.

## Remediation Phase 4: Payment Capture & Webhook Integrity
- Observed defect: the webhook verified its HMAC over `JSON.stringify(req.body)`, which can differ from the bytes Razorpay signed. `express.json` now captures `req.rawBody`, and `verifyWebhookSignature` accepts `string | Buffer`.
- Extracted the capture pipeline into `src/services/paymentCapture.service.ts`. `/payments/verify` and `/payments/webhook` both call `capturePayment`.
- Capture is claimed with an atomic `updateMany` from `CREATED|AUTHORIZED`, then order status, Instant Iron pair load/assignment, revisions, arrival OTP and confirmation notification are each guarded so retries and verify/webhook races converge without duplicating side effects.
- Added provider-order matching plus amount (paise) and currency checks. A signed mismatch returns `400 PAYMENT_AMOUNT_MISMATCH` and leaves the payment uncaptured.
- Webhook now handles `payment.captured` and `payment.failed`, persists the raw payload, ignores unknown provider order ids with a warning, and returns `{ received: true }` so providers do not retry indefinitely.
- Added `tests/webhookSignature.test.ts` (2 tests) and a webhook integration test.
- Observed GREEN: backend 5 files / 20 tests passed; `tsc --noEmit` passes.
- Live Razorpay webhook delivery remains unverified; only the `DEV_MOCK` signature path is exercised. Updated `TESTING.md` and `DEPLOYMENT.md`.
- Added `tests/helpers/resetTestData.ts` after discovering the suite was not isolated: the seed upserts and never truncates, so repeated runs accumulated orders until today's slots hit capacity and order creation returned `400 SLOT_FULL` (the same failure surfaced when running root `npm test`). `beforeAll` now deletes the seeded customer's prior order graph and resets pair load before logging in.
- Observed GREEN twice in a row: backend 5 files / 20 tests passed, then `npm test` passed backend + frontend.

## Remediation Phase 5: Transactional Assignment Integrity
- Extracted `/admin/orders/:id/assign` into `src/services/assignment.service.ts`. The route only validates input and delegates; the transaction now owns every check.
- Assignment is atomic: the order row, pair capacity claim, active-assignment swap, `pairId` update, status transition, and audit row all commit together or not at all.
- Capacity is claimed with a conditional `updateMany` (`currentLoad < maxDailyCapacity`) so two concurrent assignments cannot both consume the last slot. Reassignment decrements the previous pair's load (guarded against going below 0) and deactivates its assignment row.
- Enforced rules: pair must be rostered for the order's service date (today for `INSTANT_IRON`), order address's service area must be enabled, pair/driver/washer must be `AVAILABLE`, pair must not be cooling down, and pair must not be held by another customer's live reservation.
- Every bypass (`overrideUnavailable`, `overrideCapacity`, `overrideCooldown`, `overrideServiceDate`, `overrideServiceArea`, `overrideReservation`) is explicit, requires a reason, and is recorded in the audit entry. No silent overrides.
- Made `transitionOrderStatus` accept an optional transaction client so the status change joins the assignment transaction rather than opening a nested one.
- Made `recordAuditLog` accept an optional transaction client for the same reason.
- Added `tests/assignment.test.ts` (8 tests) covering service-date mismatch, capacity, cooldown, unavailable + audited override, disabled service area, non-assignable status, idempotent re-assign, and capacity release on reassign.
- Observed GREEN: backend 6 files / 28 tests passed; `tsc --noEmit` passes; root `npm test` passes backend + frontend. Updated `TESTING.md`.

## Remediation Phase 6: Refund Execution & State Machine
- Added `src/adapters/refund.adapter.ts`. It selects the provider from the captured payment (mock-captured payments always refund in mock mode), calls Razorpay's `POST /payments/:id/refund`, and raises `REFUND_NOT_CONFIGURED` when no live provider is configured or the payment lacks a Razorpay id.
- Refunds were previously database records with an unvalidated `status` string. Added a refund state machine (`REQUESTED → PENDING → APPROVED → PROCESSING → PROCESSED`, with `FAILED → APPROVED` retry and terminal `REJECTED`). Direct `PROCESSED` updates are refused; only the execute path may reach it.
- Execution claims the refund with one conditional `APPROVED → PROCESSING` update, so concurrent requests cannot both call the provider. Failures move to `FAILED` with a retryable note and surface a non-2xx response.
- Refund amounts are validated against the captured payment minus other committed refunds, closing an over-refund hole. Partial refunds leave the payment `CAPTURED`; only a fully refunded payment becomes `REFUNDED` and moves the order to `REFUNDED` (and only when that order transition is valid, so damage compensation on a completed order does not rewrite its status).
- Routes: `POST /admin/refunds/initiate` now has Zod validation and the balance check; new `POST /admin/refunds/:id/execute` runs the adapter; `PATCH /admin/refunds/:id/status` now enforces the state machine.
- Added `tests/refundExecution.test.ts` (5 tests) and 2 state-machine/amount tests in `tests/stateMachineAndRefund.test.ts`.
- Observed GREEN twice in a row: backend 7 files / 35 tests passed; `tsc --noEmit` passes. Live Razorpay refunds remain unverified (no sandbox credentials); only `DEV_MOCK` and the safe `REFUND_NOT_CONFIGURED` path are exercised. Updated `TESTING.md` and `DEPLOYMENT.md`.

## Remediation Phase 7: Cookie-Only Sessions, Fail-Fast Secret, Strict CSP
- Removed the `localStorage` token from the frontend. `apiFetch` now only sends `credentials: 'include'`; `AuthContext`/`LoginPage` accept the returned user object and rely on `/auth/me` to discover an existing cookie session.
- Backend now authenticates only from the `clean_c_token` HttpOnly cookie. The `Authorization: Bearer` fallback was removed, so a validly signed bearer token is rejected with `401` — an intentional breaking change for non-browser clients, recorded in the README and deployment guide.
- Login responses no longer include `token`. Added `src/lib/sessionCookie.ts` with `SESSION_COOKIE_NAME` and shared set/clear options (`HttpOnly`, `SameSite=Lax`, `Secure` in production, `path: '/'`, 7-day expiry) so logout cannot leave a stale cookie behind.
- `JWT_SECRET` no longer has a production default. `resolveJwtSecret` is exported and unit-tested: development/test use a documented fallback, while production throws (and startup exits) on a blank, short, or fallback secret.
- Replaced `contentSecurityPolicy: false` with an explicit deny-by-default Helmet policy. The only external origins are Google Fonts (`style-src`/`font-src`); `object-src`, `frame-ancestors`, `base-uri`, and `form-action` are locked down, and `upgrade-insecure-requests` is production-only.
- `integration.test.ts` migrated to per-role `supertest` cookie agents and now asserts: login returns no token, the cookie is `HttpOnly`/`SameSite=Lax`, logout clears it, a bearer-only request is `401`, and the CSP has no `unsafe-inline`/`unsafe-eval`.
- Added `tests/securityConfig.test.ts` (4 tests) and rewrote `frontend/src/lib/api.test.ts` (3 tests) to assert no Authorization header is ever sent and credentials are always included.
- Observed GREEN: backend 8 files / 42 tests passed, frontend 1 file / 3 tests passed, root `npm test` passes both, and `tsc --noEmit` is clean in both packages. Verified against the built frontend that no inline script/style requires a CSP exception. Updated `README.md`, `DEPLOYMENT.md`, and `TESTING.md`.

## Remediation Phase 8: Admin Pricing Honesty
- The admin dashboard claimed hand-wash pricing, the ETA fee, distance surcharge, and the 6h/24h policy were all "configurable in Pricing Config". Only the hand-wash on/off switch existed. Replaced that claim with accurate text that separates what is editable from what is still unapproved.
- `GET /admin/pricing` now also returns the **resolved** configuration (stored rows merged over defaults), `POLICY_WINDOW_RECONCILIATION`, and `UNRESOLVED_OWNER_DECISIONS`, so the UI renders what the backend actually applies instead of re-deriving it.
- The Pricing page now edits iron / machine-wash / hand-wash prices inline (using the existing audited `PATCH /pricing/garments/:id`), shows the applied booking-fee tiers, and labels distance surcharge, window reconciliation, and lost-clothes compensation honestly as not configured or pending.
- Backend guards: garment prices must be whole rupees ≥ 0; config keys are whitelisted; enabling hand wash is refused while any active, non-excluded garment lacks a positive hand-wash price (`HAND_WASH_PRICES_MISSING`); removing a hand-wash price while hand wash is enabled is refused (`HAND_WASH_ENABLED_REQUIRES_PRICES`).
- Added `tests/adminPricing.test.ts` (4 tests) with setup/teardown that restores the seeded hand-wash state.
- Observed GREEN: backend 9 files / 46 tests passed; `tsc --noEmit` clean in backend and frontend. Updated `TESTING.md` and `DEPLOYMENT.md`.

## Remediation Phase 9: Release Gate
- Added `backend/.env.example` (the backend loads `backend/.env`; the root template alone was not enough for a fresh clone). Updated the README quick start to copy it, and corrected the root template: `VITE_GOOGLE_MAPS_API_KEY` was never read by the frontend, so it was removed. Maps calls are backend-only.
- Release checks, all observed: backend `tsc --noEmit` clean; backend `npm run build` clean; frontend `tsc && vite build` clean; root `npm test` passes backend 9 files / 46 tests and frontend 1 file / 3 tests; repeated backend runs stay green.
- Static scans: no hardcoded key/secret patterns in `backend/src` or `frontend/src`; the only `console.log` is the structured JSON logger.
- Dependency audit: frontend 0 vulnerabilities. Upgraded `zod` 3.25.76 -> 4.6.7 to clear GHSA-mrhx-c7xc-m3w5, and re-ran type checking plus all backend tests (green). The remaining Prisma CLI advisories (`deepmerge-ts`, `effect`) are dev/optional-peer only and are not imported by `dist/server.js`; the `vitest`/`tinypool` advisory is dev-only test tooling. Recorded in `TESTING.md` with the reason they are not runtime exposure.
- `TESTING.md` now carries a Release Gate table and an explicit target-acceptance statement: no browser/E2E suite exists and no staging/production environment was accessed; live Razorpay webhooks/refunds remain not sandbox-verified.
