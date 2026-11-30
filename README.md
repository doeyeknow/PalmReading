# palm-app

Full-backend palm reading web app, mirroring the eyeKnow architecture
(Next.js 14 + React 18 + TypeScript + Postgres + Stripe Checkout).

## What it is

A traditional palm reading app, never a diagnosis. The life line is read as
vitality, never lifespan. Harsh old-book material stays out. Death,
disease, lifespan-prediction, criminal-character, widowhood, caste, and
son-counting doctrine are EXCLUDED entirely.

Scan flow: camera/upload photo of a palm, optional US quarter laid flat
beside the palm as a scale reference (true quarter diameter 24.26mm).
Finger/palm measurements are reported in real millimetres when a quarter
is detected, otherwise as uncalibrated proportions with a plain note.

## Paywall model (mirrors eyeKnow)

- Free preview: hand type + top findings.
- Full report: locked until a $5.99 (599 cents) Stripe Checkout unlock.
- The unlock flag is authoritative from the server and NEVER accepted
  from a client payload. Fail closed: if the account/reading/unlock check
  does not land, the report stays locked.
- Stripe webhook is the settlement backstop; the checkout-verify endpoint
  is the return-page check (also fail closed).
- Guest readings work without an account and can be claimed into an
  account after sign-in (claim token is the credential, like eyeKnow's
  reference link).

## Environment variables (set in Vercel, Production; never in chat)

- `DATABASE_URL` — Neon Postgres connection string.
- `STRIPE_SECRET_KEY` — Same account-level secret key as eyeKnow
  (account keys work across projects; reuse eyeKnow's key).
- `STRIPE_WEBHOOK_SECRET` — NEW, do NOT reuse eyeKnow's. Create a
  separate webhook endpoint in the Stripe dashboard pointing at this
  app's `/api/stripe/webhook` URL; use THAT endpoint's signing secret.
  Reusing eyeKnow's webhook secret would fail signature verification.
- `SESSION_SECRET` — session token signing secret (read from env; sessions
  degrade to plain SHA-256 token hashes when unset, exactly like eyeKnow).

Without `DATABASE_URL`, account APIs report "not configured" and the app
runs in on-device preview-only mode. Without `STRIPE_SECRET_KEY`,
checkout reports "stripe not configured" and nothing unlocks.

## API routes

- `GET /api/auth/me`, `POST /api/auth/register`, `POST /api/auth/login`,
  `POST /api/auth/logout`
- `POST /api/readings`, `GET /api/readings`, `GET /api/readings/[id]`,
  `POST /api/readings/claim`
- `POST /api/checkout`, `GET /api/checkout/verify`
- `POST /api/stripe/webhook`

## Deploy

Staging lives on its own NEW Vercel project. Never deploy to the
`palm-reading` production project and never move the `palm.eyeknow.app`
domain (that project serves the original static app).

## Develop

- `npm install`
- `npm run dev`
- `npm run build`
