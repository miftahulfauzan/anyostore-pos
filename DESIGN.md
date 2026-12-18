---
name: Anyostore Denim Operations
colors:
  primary: "#1E3A5F"
  denim-700: "#2E5D8F"
  denim-500: "#5A8BBF"
  denim-300: "#7FA8CF"
  mobile-background: "#F5F1EA"
  web-background: "#F8FAFC"
  surface: "#FFFFFF"
  text: "#1E3A5F"
  muted-text: "#475569"
  border: "#E7E0D6"
typography:
  web: "Plus Jakarta Sans"
  web-numeric: "IBM Plex Mono (tabular-nums for prices, SKU, invoice, metrics)"
  mobile: "Platform sans-serif"
rounded:
  controls: 10-14px
  surfaces: 12-16px
spacing:
  scale: "4/8/12/16/24/32"
---

## Product direction

Anyostore is a practical stock and point-of-sale tool for apparel teams. Keep dense operational screens calm, legible, and efficient. Use the same denim identity on web and mobile, with a warm cream canvas on mobile and a cool neutral canvas on web.

## Color and type

- Denim `#1E3A5F` is the primary action and navigation color. Use `#2E5D8F`, `#5A8BBF`, and `#7FA8CF` as restrained supporting blues.
- Use white surfaces, readable navy text, muted slate text, and thin neutral borders. Do not use pink as brand styling, and reserve monospace (`IBM Plex Mono` with `tabular-nums`) strictly for numeric metrics, prices, SKUs, and invoices.
- Functional stock/transaction states and destructive actions may use semantic green, orange, or red. These are not brand accents, and normal-size text must maintain at least 4.5:1 contrast against its surface.
- Web uses Plus Jakarta Sans (with IBM Plex Mono for aligned numeric columns). Mobile uses the native platform sans-serif. Keep hierarchy and spacing consistent across platforms.

## Surfaces and elevation

- Use borders and tonal separation for ordinary cards and data panels; do not give every surface the same shadow.
- Reserve shadows for genuine overlays and floating controls where depth communicates layering.
- Mobile data cards are solid and lightweight. Keep blur optional and avoid per-card backdrop filters.
- Preserve clear focus indicators, accessible touch targets, keyboard access, and distinct loading, empty, and error states.
