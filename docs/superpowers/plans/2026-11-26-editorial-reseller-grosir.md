# Editorial Reseller and Grosir Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local preview of the approved editorial carousel and quick product picker on both reseller and grosir catalogs, with no production publication.

**Architecture:** Keep both hosts on the existing shared `LandingClient`. Load up to five featured products for the current branch, render an accessible responsive carousel, and open the existing picker for the selected product. Preserve the current cart, stock checks, price source, and separate reseller/grosir order modes.

**Tech Stack:** Next.js 16, React 18, scoped CSS in `LandingClient.js`, Node.js built-in test runner, and the existing Next dev server for local visual review.

**Spec:** `docs/superpowers/specs/2026-11-26-editorial-reseller-grosir-design.md`

## Global Constraints

- Reuse `LandingClient`; reseller/grosir identity remains controlled by `branchSlug`, `wholesaleCopy`, and `orderMode`.
- Use public catalog photos only; no new assets, dependencies, API routes, or database changes.
- The existing product picker remains the cart entry point; stock and price come from the product API response.
- Preserve configured grosir minimums, reseller's no-minimum rule, WhatsApp ordering, and reseller system-order flow.
- Keep SEO metadata, public URLs, and checkout behavior unchanged.
- Carousel transitions use opacity/transform only, last at most 400 ms, and honor `prefers-reduced-motion`.
- Verify on local routes `/grosir` and `/reseller`; do not push or deploy.

## Review Focus

- Reseller featured products must carry the reseller branch scope; grosir uses its existing default branch. Pin this in the feature test.
- Empty-photo catalogs must hide the hero; one-slide catalogs must hide unusable controls. Pin this in the feature test.
- Keyboard focus, hover, and reduced-motion must stop automatic rotation. Pin this in the feature test.
- Quick view must call the existing product picker and preserve product-level stock/price handling. Pin this in the feature test.
- Minimum-order copy must use the current grosir setting and remain absent in reseller mode. Pin this in the feature test.

---

### Task 1: Add landing hero regression coverage

**Files:**
- Create: `frontend/test/landing-editorial-hero.test.cjs`
- Read: `frontend/app/LandingClient.js`, `frontend/app/reseller/page.js`, `frontend/app/grosir/page.js`

**Interfaces:**
- Consumes: current `LandingClient` props and product picker API.
- Produces: regression checks for the hero branch scope, photo filtering/slide cap, accessible controls, reduced-motion/pause behavior, picker reuse, and order-mode copy.

- [ ] **Step 1: Write failing tests** named:
  - `featured products are branch-scoped, photo-backed, and capped at five`
  - `hero and controls handle zero and one featured product`
  - `carousel controls are labeled and rotation pauses for hover, focus, and reduced motion`
  - `hero quick-view action opens the existing product picker`
  - `minimum-order copy uses grosir settings and is hidden for reseller`
- [ ] **Step 2: Run the focused test and confirm the new behavior is missing**

Run: `node --test frontend/test/landing-editorial-hero.test.cjs`

Expected: FAIL on the absent editorial hero and dynamic minimum copy; existing reseller/grosir route props remain valid.

---

### Task 2: Implement the editorial carousel and picker entry

**Files:**
- Modify: `frontend/app/LandingClient.js`
- Test: `frontend/test/landing-editorial-hero.test.cjs`

**Interfaces:**
- Consumes: `branchReady`, `branchId`, `products`, `openPicker`, `minOrderQty`, `isResellerOrder`.
- Produces: featured product carousel before the catalog, with a “Pilih produk” action that calls `openPicker(activeProduct)`.

- [ ] **Step 1: Fetch featured products for the current branch** with `limit=5` and `sort=newest`; keep only rows with `photo_path`, and reset the active slide if the list changes.
- [ ] **Step 2: Add accessible carousel controls** with previous/next buttons, numbered indicators, 5-second rotation when there are multiple slides, hover/focus pause, and cleanup on unmount. Disable autoplay for `prefers-reduced-motion: reduce`.
- [ ] **Step 3: Add the responsive hero** between the sticky header and feature strip. Show photo, product name, product price, and a quick-view action; hide the hero for zero slides and hide carousel controls for one slide.
- [ ] **Step 4: Reuse the current picker** for hero quick view and change its fixed “Minimal 4 pcs” note to the configured grosir value; omit that note in reseller mode. Do not add variant stock or price calculations.
- [ ] **Step 5: Run the focused regression test**

Run: `node --test frontend/test/landing-editorial-hero.test.cjs`

Expected: PASS all five tests.

---

### Task 3: Verify the local preview

**Files:**
- Verify: `frontend/app/LandingClient.js`
- Verify: `frontend/test/landing-editorial-hero.test.cjs`

**Interfaces:**
- Consumes: completed carousel and focused regression test.
- Produces: passing build and local visual review of both catalog modes.

- [ ] **Step 1: Run the focused test and relevant existing regressions**

Run: `node --test frontend/test/landing-editorial-hero.test.cjs frontend/test/reseller-landing.test.cjs frontend/test/reseller-order-mode.test.cjs frontend/test/landing-branch-scope.test.cjs`

Expected: PASS all tests.

- [ ] **Step 2: Build the frontend**

Run from `frontend`: `npm run build`

Expected: Next.js production build completes successfully.

- [ ] **Step 3: Start the local preview and inspect both modes**

Run from `frontend`: `NEXT_PUBLIC_API_URL=https://grosir.anyostore.id/api npm run dev -- --hostname 127.0.0.1 --port 3100`

Open `http://127.0.0.1:3100/grosir` and `http://127.0.0.1:3100/reseller` on desktop and mobile. Expected: each page shows its correct branch products, carousel arrows/dots, quick-view picker, correct minimum-order copy, and cart count. Requests use public read endpoints; do not submit an order.

- [ ] **Step 4: Keep the result local for review**; no push, merge, or deployment is part of this task.
