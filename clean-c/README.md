# Clean C — Doorstep Laundry & Ironing Platform (MVP)

**Clean C** is a production-minded MVP for a doorstep laundry and ironing service in **Jaipur, Rajasthan, India**, connecting customers with fixed daily **Driver Bhaiya** + **Washer Aunty** pairs.

## Tech Stack

- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS v4 (`Clean C Fresh Green` design system)
- **Backend:** Node.js + Express + TypeScript + Zod + Helmet + Rate Limiting
- **Database & ORM:** Prisma ORM (SQLite for zero-config local dev; PostgreSQL requires changing the datasource provider in `prisma/schema.prisma` and re-baselining migrations — see [DEPLOYMENT.md](./DEPLOYMENT.md))
- **Testing:** Vitest + Supertest

## Quick Start

```powershell
# 1. Install dependencies and create the local backend env file
cd "c:\Users\piyus\OneDrive\Desktop\Clean C\clean-c\backend"
Copy-Item .env.example .env
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed

cd "c:\Users\piyus\OneDrive\Desktop\Clean C\clean-c\frontend"
npm install

# 2. Run backend (http://localhost:4000)
cd "c:\Users\piyus\OneDrive\Desktop\Clean C\clean-c\backend"
npm run dev

# 3. Run frontend (http://localhost:5173) in a second terminal
cd "c:\Users\piyus\OneDrive\Desktop\Clean C\clean-c\frontend"
npm run dev
```

## Development Accounts (Seeded)

- **Admin:** `admin@cleanc.in` / `Admin@CleanC2026`
- **Customer (OTP):** `+919876543210` (Dev OTP: `123456` when `DEV_OTP_MODE=true`)
- **Driver Bhaiya (Hindi):** `+919000000101` / `Staff@CleanC2026`
- **Washer Aunty (Hindi):** `+919000000201` / `Staff@CleanC2026`

## Authentication & Sessions

Sessions are **HttpOnly cookies only**. Successful customer OTP verification and staff login set a `clean_c_token` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production, 7-day expiry) and the JSON response returns only the user object — no token. The browser never reads the token, and the backend does not accept an `Authorization: Bearer` header as an alternative credential.

- Clients must send requests with credentials (`fetch(..., { credentials: 'include' })`); the frontend `apiFetch` helper already does.
- Logout clears the cookie with matching attributes.
- A cross-origin frontend needs `CORS_ORIGIN` set exactly and a credentialed CORS policy; the simplest production deployment is same-origin behind one reverse proxy.
- `JWT_SECRET` must be a unique value of at least 32 characters in production; startup fails otherwise.

## Unresolved Business Rules

Rules the owner has not approved are deliberately stored as `null` or `ADMIN_REVIEW`, not as invented values. The ETA > 30 minute fee is owner-approved at ₹150. The authoritative pending list lives in [DEPLOYMENT.md](./DEPLOYMENT.md) §4 and is exported by the backend as `UNRESOLVED_OWNER_DECISIONS`.

## Documentation

- [DEVELOPMENT_LOG.md](./DEVELOPMENT_LOG.md) — Phase-by-phase build log
- [TESTING.md](./TESTING.md) — Test suite & verification guide
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Production deployment, credentials, and security checklist
- [.env.example](./.env.example) — Combined environment variable reference
- [backend/.env.example](./backend/.env.example) — Backend `.env` template (copy to `backend/.env`)
