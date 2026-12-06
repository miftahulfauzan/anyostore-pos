# Slip Transfer Stok A6 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make transfer printouts consistently use A6 and keep long item lists readable across pages, with no SKU printed.

**Architecture:** Reuse the selected transfer row and existing print-only sheet. Use a named CSS page for this printout so the global A4 report rule cannot override it, and use a repeating table head for multipage item lists. No backend or API changes.

**Tech Stack:** Next.js 16 client component, React, CSS print rules.

**Spec:** `docs/superpowers/specs/2026-12-01-transfer-slip-a6-design.md`

## Global Constraints

- Print paper is A6 portrait.
- Apply A6 as exact page dimensions `105mm 148mm` on a transfer-only named page.
- Keep the transfer number, date, status, admin, source and destination, notes, total, and every incoming item.
- Do not print SKU. Keep item name, quantity, optional variant color, and stock before/after when available.
- Do not change transfer data, endpoints, cancellation, or the on-screen history.
- Do not change other reports' A4 page size.
- Preserve all pre-existing unrelated workspace changes; do not commit the dirty workspace.

## Review Focus

- A transfer with 59 items starts its list on page one and continues without leaving a nearly empty page.
- Every continuation page repeats the transfer number and item heading.
- Long product names, colors, and notes wrap without overlapping quantity or page edges.
- Missing optional color or stock movement values do not show placeholders or broken separators.
- Other print pages retain their existing A4 layout.

## Files

- `frontend/app/inventory/transfers/page.js` — compact incoming-item table, with SKU omitted and existing stock audit values retained.
- `frontend/app/globals.css` — transfer-only named A6 page and flow/repeating-header rules; remove fixed document height and the avoid rule that holds the whole item list together.
- `frontend/test/transfer-history-a6-print.test.cjs` — update the existing page-size assertion to recognize the named page with exact dimensions; add no test cases.

## Task 1: Correct the transfer print sheet and pagination

- [x] Convert `TransferPrintDetailColumn` to a semantic table with a repeating `thead`; print product name and quantity prominently, and put optional variant color and stock before→after in the secondary line. Do not render `line.sku` or repeated branch/warehouse names in this print component.
- [x] Assign the print root to a named `@page` rule sized `105mm 148mm`; retain global A4 rules for reports. Allow the document and item table to flow between pages and keep each row intact.
- [x] Update the existing page-size assertion for the named page and exact dimensions. Do not add test cases or run automated tests.
- [ ] Inspect the resulting print layout against the supplied long-transfer example: A6 dimensions, no blank first page, repeated transfer number/table heading, readable quantities, and all rows continuing across pages. Blocked because the browser security policy rejected opening the local `file:` preview.
- [x] Review the final diff and confirm unrelated pre-existing edits remain untouched.
