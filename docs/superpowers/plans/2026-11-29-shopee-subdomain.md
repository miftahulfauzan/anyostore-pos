# Shopee Subdomain Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy the Shopee Growth Advisor as a private, separately running app at `https://shopee.anyostore.id` through the POS release pipeline.

**Architecture:** Copy the existing dependency-free Node app into `shopee-dashboard/`, harden its OAuth/session/token lifecycle, then run it in its own Docker service. Caddy routes the Shopee hostname to host loopback port `4173`; CI and the release script build and verify the same release SHA for all three services.

**Tech Stack:** Node.js 22, built-in `node:crypto`, Docker Compose, Caddy, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-29-shopee-subdomain-design.md`

## Global Constraints

- Keep Shopee data and its database state separate from POS products, stock, transactions, and database.
- Serve only `shopee.anyostore.id`; the app port must bind to host loopback `127.0.0.1:4173`.
- Keep `SHOPEE_REDIRECT_URL` at `https://shopee.anyostore.id/api/auth/callback`; the Shopee **Test Redirect URL Domain** is only `https://shopee.anyostore.id`.
- Use sandbox API/auth endpoints from the existing app environment until the Shopee app is approved for production.
- Keep Partner Key, dashboard login values, session secret, and token-encryption key in the VPS `.env.production` only.
- Keep OAuth tokens encrypted in the Shopee service volume and retain the original Documents project unchanged.
- Do not add new test cases or run test suites under the current user instruction; update existing deployment fixtures/assertions only where the new service makes them stale. Run only syntax/configuration checks and release health checks that are part of deploy operations.
- Preserve all unrelated edits already present in the workspace.

## Review Focus

- Invalid or missing encryption/session secrets must stop startup with a clear message and must not expose Shopee tokens; validate config parsing and review startup behavior.
- An expired access token after container restart must reload persisted expiry metadata and use the refresh token; inspect the token load/save/refresh path.
- OAuth callbacks with absent, mismatched, or stale state/cookie must continue to fail closed; inspect the callback path and use the existing signed-state checks.
- Unauthenticated requests must not read `/api/status` or `/api/shop/overview`; review the route guard and keep only login, callback, static login assets, and minimal health reachable.
- The callback must return to the public app origin and health must report the current `RELEASE_SHA`; inspect both the callback redirect and release endpoint checks.

---

### Task 1: Copy and package the Shopee app

**Files:**
- Create: `shopee-dashboard/package.json`
- Create: `shopee-dashboard/server.js`
- Create: `shopee-dashboard/index.html`
- Create: `shopee-dashboard/src/app.js`
- Create: `shopee-dashboard/src/shopee-api.js`
- Create: `shopee-dashboard/src/recommendations.js`
- Create: `shopee-dashboard/src/styles.css`
- Create: `shopee-dashboard/.env.example`
- Create: `shopee-dashboard/Dockerfile.production`

**Interfaces:**
- Preserve existing app exports and endpoint contracts while moving the source from `/Users/anyo/Documents/Shope open platform`.
- `GET /api/health` returns `{ ok: true, release_sha: string }` for release verification.
- The container listens on `0.0.0.0:4173`; Docker publishes only host loopback.

- [x] Copy the production source into `shopee-dashboard/`; leave the original Documents folder and its test files untouched.
- [x] Add a `check` script to `shopee-dashboard/package.json` that runs `node --check` against `server.js` and all files in `src/`.
- [x] Add `Dockerfile.production` using `node:22-alpine`, a non-root runtime user, `RELEASE_SHA` argument and OCI revision label, and `node server.js` startup.
- [x] Add `/api/health` with the exact JSON interface above and configure the server host through `HOST` so Docker can publish loopback-only.
- [x] Replace the successful callback's hardcoded localhost redirect with the origin derived from `SHOPEE_REDIRECT_URL`.
- [x] Add a non-secret `.env.example` documenting sandbox URLs, `SHOPEE_REDIRECT_URL`, port/host, dashboard credential, session secret, and token-encryption key names.
- [x] Run `npm run check --prefix shopee-dashboard`; expect exit code `0`.

### Task 2: Add dashboard authentication and encrypted token persistence

**Files:**
- Create: `shopee-dashboard/src/session-auth.js`
- Create: `shopee-dashboard/src/token-store.js`
- Modify: `shopee-dashboard/server.js`
- Modify: `shopee-dashboard/index.html`
- Modify: `shopee-dashboard/src/app.js`
- Modify: `shopee-dashboard/src/styles.css`

**Interfaces:**
- `createSessionAuth({ username, password, secret })` returns `issueCookie(username)`, `isAuthenticated(req)`, and `clearCookie()`.
- `loadTokenState({ filePath, encryptionKey })` returns the decrypted token state or an empty initial state.
- `saveTokenState({ filePath, encryptionKey, state })` writes encrypted token state atomically.
- Login uses `POST /api/auth/login`; logout uses `POST /api/auth/logout`; the client checks `GET /api/session` before fetching Shopee data.

- [x] Implement HMAC-signed, expiring HttpOnly/Secure/SameSite=Lax session cookies in `session-auth.js`, using constant-time credential comparison.
- [x] Implement AES-256-GCM encryption and atomic file replacement in `token-store.js`; reject encryption keys that do not decode to exactly 32 bytes.
- [x] Load persisted token state at startup and save it after token exchange and token refresh, including `expiresAt`.
- [x] Add login/session/logout API routes; require a valid app session for `/api/status`, `/api/auth/start`, and `/api/shop/overview`.
- [x] Keep `/api/auth/callback` outside the app-session guard but retain HMAC state, nonce cookie, age, and timing-safe signature validation.
- [x] Keep `/api/health` public and minimal. Serve the login shell and its static assets without a session; do not include shop data in those responses.
- [x] Add a login view and logout control to the existing dashboard; load status and shop data only after `GET /api/session` reports authenticated.
- [x] Run `npm run check --prefix shopee-dashboard`; expect exit code `0`.

### Task 3: Add the production service and Caddy hostname

**Files:**
- Modify: `docker-compose.production.yml`
- Modify: `deploy/Caddyfile`
- Modify: `.gitignore`

**Interfaces:**
- Compose service: `shopee-dashboard`.
- Container name: `anyostore-shopee-dashboard-live`.
- Image name: `anyostore-pos-shopee-dashboard:${RELEASE_SHA}`.
- Host port: `127.0.0.1:4173:4173`.
- Persistent volume: `shopee_dashboard_data:/app/data`.
- Caddy hostname: `shopee.{$APP_DOMAIN}`; upstream: `127.0.0.1:4173`.

- [x] Add the service with the required release label, Node 22 Dockerfile, loopback port, health check against `/api/health`, `restart: unless-stopped`, dedicated token volume, and explicit Shopee environment variables.
- [x] Add a `shopee.{$APP_DOMAIN}` Caddy block that reverse-proxies all paths to `127.0.0.1:4173` and uses the existing HTTPS/header policy.
- [x] Ignore `shopee-dashboard/data/` and any local `.env` files so encrypted runtime data and local credentials are not tracked.
- [x] Run `docker compose -f docker-compose.production.yml config` using a temporary non-secret env file with placeholder values; expect valid rendered YAML and loopback-only port publication.

### Task 4: Include Shopee in CI and release verification

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `.github/workflows/deploy.yml`
- Modify: `scripts/deploy/release.sh`
- Modify: `scripts/deploy/test/config.test.cjs` to align existing release command assertions with the third service.
- Modify: `scripts/deploy/test/release.test.cjs` to teach its existing fake Docker inspection about `shopee-dashboard`; do not add new test cases.

**Interfaces:**
- Build tag: `anyostore-pos-shopee-dashboard:$RELEASE_SHA`.
- Live container: `anyostore-shopee-dashboard-live`.
- Container health URL: `http://127.0.0.1:4173/api/health`.
- Public health URL: `https://shopee.anyostore.id/api/health`.

- [x] Add `npm run check --prefix shopee-dashboard` to the existing Node 22 CI frontend job; do not require Shopee credentials in CI.
- [x] Extend built/live image assertions, service startup, health waiting, and endpoint verification in `release.sh` to include `shopee-dashboard` and the exact release SHA.
- [x] Keep the current migration, backend/frontend ordering, disk cleanup policy, legacy checks, and main-domain validation unchanged.
- [x] Add a public `shopee.anyostore.id/api/health` verification to the deploy workflow and require `ok: true` plus the exact SHA.
- [x] Run `bash -n scripts/deploy/release.sh` and `npm run check --prefix shopee-dashboard`; expect exit code `0` for both.

### Task 5: Update deployment documentation and hand off runtime setup

**Files:**
- Modify: `docs/agents/web-deploy.md`
- Modify: `docs/README.md` if the new Shopee service needs an entry in the deployment map.

- [x] Document the hostname, service name, loopback port, callback-domain distinction, and VPS-only environment values.
- [x] Document that the user must set Partner ID/Key and the dashboard/session/encryption secrets in VPS `.env.production`, then authorize the shop from the dashboard.
- [x] Provide the user the exact Shopee-console domain value `https://shopee.anyostore.id` and callback value `https://shopee.anyostore.id/api/auth/callback`.
- [x] Do not deploy to production or enter partner secrets; deliver the concrete changes and ask for final deployment approval.
