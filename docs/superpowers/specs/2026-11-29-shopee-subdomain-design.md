# Shopee Growth Advisor at shopee.anyostore.id

**Status:** Draft for user approval  
**Chosen approach:** Separate Shopee service in the POS repository and production Compose/release pipeline.

## Intent

Publish the existing Shopee Growth Advisor at `https://shopee.anyostore.id` as a separately running app on the current VPS. It will use Shopee Open Platform for its own shop dashboard. It will not read or write POS products, stock, sales, or the POS database.

The DNS screenshot shows an `A` record named `shopee` pointing to `43.134.130.168`. A DNS lookup from this workspace was denied by the sandbox, so the record has not been independently resolved here.

## Goals

- Run the Shopee app as its own container, with its own image, port, health check, and persistent data volume.
- Serve only `shopee.anyostore.id` through the existing Caddy instance; keep the app port bound to host loopback and let Caddy manage HTTPS.
- Deploy and verify the Shopee image with the same exact release SHA and release pipeline used by the POS.
- Use the Shopee sandbox settings shown by the user while keeping API and auth base URLs configurable for a later production app.
- Persist OAuth tokens encrypted across container restarts and protect dashboard/API data behind a dedicated single-admin sign-in.
- Keep the original project in Documents untouched; copy its source into a clearly named directory in this repository.

## Non-goals

- Synchronizing Shopee products, stock, orders, or payments with POS data.
- Adding Shopee order writes, listing edits, ad management, or new analytics sources.
- Replacing the POS login or sharing POS sessions with the Shopee subdomain.
- Changing DNS records; the user has already configured the `shopee` A record.

## Anti-goals

- Do not expose the Node service directly to the public internet.
- Do not leave live access tokens only in process memory or store them unencrypted.
- Do not expose the existing `/api/shop/overview` endpoint without authentication.
- Do not present mock products/keyword examples as connected Shopee data.
- Do not commit Shopee credentials or token-encryption/session secrets.

## Approaches

1. **Same repository and deploy pipeline (chosen by the user).** Add the app as an independent Compose service, add a Caddy site block, and extend the current CI/deploy release checks. This keeps one operational path while preserving process and database isolation.
2. **Separate repository/Compose project on the same VPS.** This provides independent app releases, but still requires the POS-controlled Caddy configuration to route the hostname and requires another deploy path.
3. **Separate VPS.** This isolates resource use and failures further, with added server cost and maintenance that are not needed for the current scope.

## Proposed design

### App packaging and routing

- Copy the source from `/Users/anyo/Documents/Shope open platform` into `shopee-dashboard/` in the POS repository; leave the source folder in Documents unchanged.
- Add a production Node image using the repository's Node 22 Alpine runtime convention. Configure the app to listen on the container interface and publish only `127.0.0.1:4173` on the VPS.
- Add a `shopee-dashboard` service and dedicated token-data volume to `docker-compose.production.yml`.
- Add a dedicated Caddy site block for `shopee.anyostore.id` that proxies to `127.0.0.1:4173`. Caddy will acquire and renew HTTPS certificates as it does for the existing hostnames.

### Shopee OAuth and data safety

- The Shopee console's **Test Redirect URL Domain** should be the origin only: `https://shopee.anyostore.id`.
- The app's `SHOPEE_REDIRECT_URL` remains the full callback: `https://shopee.anyostore.id/api/auth/callback`.
- Fix the current successful OAuth callback, which redirects the browser to `http://127.0.0.1:4173`, so it returns to the public app origin.
- Keep the existing HMAC OAuth state and nonce-cookie validation. The OAuth callback may be reached before the app has an authenticated app session, but must still validate its signed state and nonce.
- Protect the dashboard and all data/API endpoints with a small, dedicated single-admin login configured through VPS-only environment values. Keep `/api/health` public and minimal for release verification.
- Encrypt access/refresh tokens at rest in the service's dedicated persistent volume using a secret key supplied from the VPS-only `.env.production`. Persist token expiry metadata too, so refresh works after restart.
- Keep `SHOPEE_API_BASE` and `SHOPEE_AUTH_BASE` configurable; use the sandbox URLs currently represented in the project environment example until the user's Shopee app is approved for production.
- Keep imported CSV keyword behavior. The existing static keyword samples and mock products remain demo-only; connected product/order data comes from the existing read-only Shopee API calls.

### Release and operations

- Update CI to perform the Shopee app's production syntax/configuration check without requiring Shopee credentials.
- Extend the deploy script's build, image-revision, startup, health, and release-SHA checks to include the Shopee service.
- Verify `https://shopee.anyostore.id/api/health` through Caddy after deployment. Keep the route and `APP_DOMAIN` validation tied to `anyostore.id`.
- Add the required Shopee partner ID/key, dashboard login values, redirect URL, sandbox API/auth URLs, and token-encryption key to `.env.production` on the VPS only. Do not put secrets in GitHub workflow output or this repository.
- A real OAuth connection still requires the user to enter the Shopee Partner ID/Key into the VPS environment and authorize the shop from the dashboard; those secret values should not be sent in chat.

## Constraints and existing behavior

- The source app is a dependency-free Node HTTP server on port `4173` with static HTML/CSS/JS, OAuth handlers, product/order overview calls, and Node test files.
- The callback URL is currently derived from `SHOPEE_REDIRECT_URL`, but the successful callback hardcodes localhost; tokens live only in an in-memory object.
- The source example is configured for Shopee sandbox endpoints. Keyword-volume data is currently hardcoded/imported rather than fetched from Shopee.
- Production Caddy uses host networking and forwards to host loopback ports. The production release currently builds and verifies only the POS backend and frontend, so it must be extended explicitly for the new service.
- The current worktree contains unrelated user changes. Implementation must preserve them and avoid touching their files.

## Remaining builder decisions

- Select a compact production health response containing `ok` and `release_sha`, matching the current deploy verification convention.
- Use Node's built-in crypto APIs for token encryption and the single-admin session to avoid new dependencies unless an existing project standard argues otherwise.
- Keep the existing dashboard layout and recommendation behavior; make only the small auth state changes required to protect it.

## Approval gate

No product code, container/deploy configuration, or credentials will be changed until the user approves this design.
