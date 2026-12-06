# Android Paid Invoice Reprint Implementation Plan

> **For agentic workers:** Implement this plan in the current session, task by task.

**Goal:** Keep receipt reprints on the thermal printer and add a separate invoice action that produces a shareable PNG with a centered `PAID / LUNAS` watermark.

**Architecture:** Reuse the existing transaction receipt payload and invoice image compositor. Add an opt-in watermark to the generated image, then expose it through a separate history detail action wired to the existing invoice payload builder.

**Tech Stack:** Flutter/Dart, `share_plus`, existing invoice renderer and transaction history.

**Spec:** `docs/superpowers/specs/2026-12-01-android-paid-invoice-reprint-design.md`

## Global Constraints

- **Cetak Ulang Struk** continues to print directly to the Bluetooth thermal printer.
- **Cetak Ulang Invoice** produces a PNG and opens the existing Android share flow.
- The generated invoice watermark reads **PAID / LUNAS** and appears semi-transparent in the center.
- The paid invoice action is available only when transaction status is `completed`.
- Pre-payment share invoices remain without a watermark.
- Do not change backend/API behavior or add dependencies.
- For every mobile app change, build APK and development IPA outside OneDrive and copy both artifacts back to `mobile/build/`.

## Review Focus

- Normal share invoice: must remain watermark-free.
- Reprinted invoice: must include the watermark in the final composed PNG, including the body/footer gap.
- Transaction details without an invoice ID: must not invoke the invoice callback.
- Offline cached receipt: must continue to use the existing receipt cache fallback.
- Existing receipt action: must continue to call the thermal receipt printer.

---

### Task 1: Add optional paid watermark to invoice image generation

**Files:**
- Modify: `mobile/lib/src/invoice_share.dart`

**Interface:**
- Change `shareInvoiceImage` to accept `{bool paidWatermark = false}`.
- When true, draw a centered, semi-transparent `PAID / LUNAS` watermark onto the final composed canvas before encoding the PNG. The default path remains unchanged.

- [ ] Add the optional argument and paint the watermark after composing the body and footer.
- [ ] Confirm existing call sites omit the argument and retain the unmarked image path.

### Task 2: Add a separate reprint invoice action

**Files:**
- Modify: `mobile/lib/src/history_tab.dart`
- Modify: `mobile/lib/src/pos_page.dart`
- Modify: `mobile/lib/src/printer_setup.dart`
- Modify: `mobile/test/history_finance_compact_test.dart` (update the existing receipt-action label assertion)

**Interface:**
- Add optional `Future<void> Function(int id)? onReprintInvoice` to `HistoryTab`; production passes it, older widget callers can omit it.
- Show the invoice action only for transaction status `completed`.
- Wire it from `PosPage` to `_shareReceiptInvoice(id, paidWatermark: true)`.
- Make `loadReceiptForPrint` return the cached `payload` map, matching its online receipt shape.
- Give the history detail actions distinct labels: `Cetak Ulang Struk` and `Cetak Ulang Invoice`.
- Keep `_shareReceiptInvoice`'s normal call unmarked; pass the optional watermark flag only for the new history action.

- [ ] Add the callback and invoice action while preserving the existing thermal receipt action.
- [ ] Ensure invoice rendering uses the saved transaction payload and opens the existing image share flow.
- [ ] Keep cancelled, refunded, and other non-completed transactions from producing a `PAID / LUNAS` image.
- [ ] Unwrap offline cached receipt payloads and update the existing test assertion for the receipt-action label.

### Task 3: Build required mobile artifacts

**Files:**
- Create/copy: `mobile/build/app/outputs/flutter-apk/app-release.apk`
- Create/copy: `mobile/build/ios/ipa/anyostore-app.ipa`

- [ ] Rsync `mobile/` to `/private/tmp/mbuild2` and build the release APK there with the configured Android SDK and Java 17.
- [ ] Build the iOS release archive there and export the development IPA using `/private/tmp/export_dev.plist`.
- [ ] Copy the APK and development IPA into the workspace paths above.
- [ ] Attempt installation on connected Android/iOS devices if available.

Automated tests will not be added or run in this task per the session instruction. Physical printer output remains a device-level check.
