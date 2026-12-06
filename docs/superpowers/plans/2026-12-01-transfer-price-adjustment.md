# Transfer Price Adjustment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Apply the Rp45,000 branch price difference when an inter-store transfer creates a missing destination product.

**Architecture:** Classify the source and target branch from their existing name/type metadata. Calculate one delta, then apply it only to copied base and active wholesale prices for a newly created target product.

**Tech Stack:** Express, MySQL, Node.js.

**Spec:** docs/superpowers/specs/2026-12-01-transfer-price-adjustment-design.md

## Global Constraints

- Prices use backend/src/money.js.
- Do not modify a product price when the destination product already exists.
- Stock writes remain on adjustStock().
- Variants are image differentiators; do not use variant price as the selling price.

## Review Focus

- Basik and gudang to Blok B: add exactly Rp45,000 to base and wholesale prices.
- Blok B to Basik and gudang: subtract Rp45,000 without negative values.
- Existing destination matches and unrelated branch pairs keep their prices.
- Branch labels with spaces and different letter casing classify consistently.

---

### Task 1: Apply branch delta when the transfer creates a product

**Files:**
- Create: backend/src/transfer-price-adjustment.js
- Modify: backend/src/routes/inventory-control.js

**Interfaces:**
- The helper consumes source/target branch name and type, returns the signed price delta in rupiah.
- The transfer route applies the helper only in its existing missing-destination creation path.

- [ ] Add the small branch-classification helper and use money() to adjust copied product and wholesale prices.
- [ ] Join branch metadata when loading transfer warehouses; leave matching, stock, media, and existing destination prices unchanged.
- [ ] Review the final diff against the four review-focus cases; do not run tests unless requested.
