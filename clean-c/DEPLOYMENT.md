# Clean C — Deployment & Security Guide

## 1. Required Production Environment Variables

Configure these in your hosting environment (never commit `.env` to Git):

- `NODE_ENV=production`
- `DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/cleanc?schema=public"` (switch `provider = "postgresql"` in `backend/prisma/schema.prisma` before generating production migrations)
- `JWT_SECRET` — Strong random secret (minimum 32 characters)
- `CORS_ORIGIN` — Exact production frontend origin
- `DEV_OTP_MODE=false` (automatically enforced false when `NODE_ENV=production`)
- `DEV_MOCK_PAYMENT=false` (automatically enforced false when `NODE_ENV=production`)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `GOOGLE_MAPS_API_KEY` (restrict by server IP / HTTP referrer in Google Cloud Console)

### Session and browser security

- Sessions are HttpOnly cookies (`clean_c_token`), never tokens in JSON or `localStorage`. `Secure` is set automatically when `NODE_ENV=production`, so HTTPS is required in production.
- The backend only reads the session cookie. `Authorization: Bearer` is intentionally rejected, so any non-browser client must manage the cookie jar itself.
- `CORS_ORIGIN` must be the exact frontend origin. Cross-site cookie use additionally requires a trusted HTTPS setup and `SameSite` review; a single-origin reverse proxy (frontend and `/api` on one host) avoids the problem.
- `helmet` serves a deny-by-default CSP: `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`. The only third-party origins allowed are `fonts.googleapis.com` (styles) and `fonts.gstatic.com` (fonts). Adding an inline script, inline style, or new third-party asset requires a deliberate CSP change.
- In production `JWT_SECRET` must be a unique value of at least 32 characters; the server refuses to start with a blank, short, or development-fallback secret.

### Webhook notes

- `POST /api/v1/payments/webhook` is mounted after a JSON parser that preserves the raw request bytes. The `x-razorpay-signature` HMAC is verified over those exact bytes; re-serializing the parsed body would invalidate legitimate signatures.
- Client verification (`/api/v1/payments/verify`) and webhook capture share one pipeline. Capture is claimed atomically, and order status, assignment, revision, OTP and notification side effects are each guarded, so webhook retries and verify/webhook races are idempotent.
- A signed webhook whose `amount` (paise) or `currency` disagrees with the stored payment is rejected with `400` and the payment is left uncaptured.
- The live Razorpay webhook path is implemented but has **not** been sandbox-verified against Razorpay; only the `DEV_MOCK` signature path is covered by the automated tests.

## 2. Build & Database Migration

Migration history is committed in `backend/prisma/migrations`. `20260101000000_init` is the SQLite baseline that matches the existing `db push` schema.

```bash
cd backend
cp .env.example .env   # fill in production values; never commit .env
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
npm start
```

Verify the migration state at any time:

```bash
cd backend
npm run db:migrate:status
```

Notes:

- **Never run `prisma migrate dev` against a database that was created with `db push`.** It will detect drift and offer to reset the database. Author new migrations with `prisma migrate dev --create-only` only on a fresh, disposable database.
- Switching to PostgreSQL requires changing `provider = "postgresql"` in `backend/prisma/schema.prisma`, then deleting and re-baselining `backend/prisma/migrations` against a clean PostgreSQL database. The SQLite baseline is not portable.
- `backend/prisma/dev.db.bak` is a local safety copy created before the baseline was recorded; it is not used by the application.

```bash
cd frontend
npm ci
npm run build
# Serve frontend/dist via CDN/Nginx/Vercel and proxy /api/* to the backend
```

## 3. Secure Admin Creation

Do **not** use the development seed password in production. After deploying, create the initial admin user via a one-off script with a strong password hashed via `bcryptjs`, or update the seeded admin password immediately.

## 4. Unresolved Business Decisions (Owner Approval Required Before Launch)

1. Exact **Hand Wash** per-garment prices (disabled by default). The admin Pricing page can now set them; enabling hand wash is refused until every active garment has a positive hand-wash price, and a live price cannot be removed while hand wash is enabled.
2. Whether **extra-garment requests** qualify for the 20% combo discount.
3. **Distance surcharge** rules (currently `null` and not applied; not "compiled into booking fee").
4. Exact **Jaipur service-area polygon boundaries** (currently validated by pincode).
5. Operational reconciliation between **6-hour complaint window** and **24-hour refund initiation window** (`POLICY_WINDOW_RECONCILIATION = 'PENDING_OWNER_APPROVAL'`).
6. **Lost-clothes compensation** policy (currently `ADMIN_REVIEW`; no automatic percentage is applied).
7. **Employee emergency** reassignment workflow during an active service (current behaviour is manual: the employee is marked `EMERGENCY` and an issue is filed; the order is not reassigned automatically).
8. Per-pair **daily capacity semantics**: `maxDailyCapacity` defaults to 8. Capacity is now claimed atomically on both auto- and admin-assignment and released on reassignment, but it is still not decremented on completion/cancellation, so long-running days will under-count available capacity until a reconciliation job exists.
9. **Refund window enforcement**: the 24-hour refund window is documented but not currently enforced by the refund initiation flow.

### Resolved

- **ETA > 30 minutes**: owner-approved ₹150 booking fee (2026-12-02). Kept configurable through the pricing config; enforced by the pricing engine and covered by tests.
- **Refund execution**: refunds now run through `src/adapters/refund.adapter.ts` (Razorpay `POST /payments/:id/refund`) with a `DEV_MOCK` mode and a safe `REFUND_NOT_CONFIGURED` failure that never marks a refund `PROCESSED`. The live Razorpay path is implemented but **not sandbox-verified**; verify it with real sandbox keys before launch.
- **Refund over-payment**: refund amounts are validated against the captured payment minus other committed refunds, and a refund state machine prevents arbitrary status jumps.

## 5. Dependency Security

- Run `npm audit --omit=dev` in both `backend` and `frontend` before each deploy. The frontend was clean at the last gate; `zod` was upgraded to 4.6.7 to clear a validation memory-exhaustion advisory, and all tests pass on it.
- The remaining backend `npm audit` output points at `@prisma/config` (`deepmerge-ts`, `effect`). That code is loaded by the Prisma CLI, which `@prisma/client` lists only as an **optional peer dependency**; the deployed server imports `@prisma/client`, not `@prisma/config`. Treat it as a dev-tool advisory, re-check it on each Prisma upgrade, and do not describe the runtime as fully audit-clean.
- Dev-only tooling advisories (for example `vitest`/`tinypool`) do not ship in a production build. Do not install dev dependencies in the production image: `npm ci --omit=dev` after building.
- Request bodies are capped at 1 MB and `/api` is rate-limited. Raise either limit only with a matching review of validation memory costs.
