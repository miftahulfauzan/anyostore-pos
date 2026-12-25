# Shopee Ads — Aturan Optimasi (pengetahuan tetap)

Berlaku untuk semua campaign Shopee Ads (GMV Max ROAS/Auto, Iklan Produk, Iklan Toko).
Sumber: FAQ resmi Shopee Ads Indonesia + kebijakan over-delivery + data toko via MCP Shopee.

## PPN 11%

Semua angka biaya iklan (spend, biaya per order, ACOS, ROAS, laba bersih, laporan harian PDF/MD, dan MCP) **wajib menghitung PPN 11%** dari `expense`/`cost` Shopee Ads API. Konstanta tunggal ada di `shopee-dashboard/src/shopee-api.js` (`ADS_PPN_RATE = 0.11`, `applyAdsPpn()`). Jangan menambahkan PPN lagi di tempat lain; data tersimpan (`ads.json`) menyimpan `expenseIncludesPpn: true` agar tidak terhitung ganda.

## Aturan praktis

1. **Jangan sentuh campaign di 7 hari pertama** setelah dibuat/diubah.
2. **Evaluasi per 3–7 hari**, bukan tiap hari/jam.
3. **Kalau mau ubah: maks 1× per hari**, besaran **±10–20%** saja.
4. **Beri waktu 7 hari** setelah perubahan sebelum menilai hasil.
5. **Jangan on/off iklan berulang kali** dalam sehari — masuk kategori berisiko (over-delivery).
6. **Campaign dengan spending tapi 0 order**: evaluasi produk/harga atau pause dulu, jangan terus naikkan target/budget.

## Kenapa

- GMV Max ROAS punya *learning phase* ±7–14 hari. Setiap perubahan setting (termasuk target ROAS) membuat fase belajar **mulai ulang dari Hari 0**; performa fluktuatif selama fase ini.
- Perubahan terlalu sering/ekstrem (on-off, ubah modal drastis, ganti produk iklan) bisa memicu kebijakan **over-delivery**: pembatasan traffic hingga pembekuan akun.
- Target ROAS terlalu tinggi membuat algoritma selektif berlebihan → spend dan traffic terbatas.

## Sumber resmi

- GMV Max ROAS (fase penyesuaian 14 hari, reset Hari 0): https://iklan.shopee.co.id/learn/faq/572/1576
- FAQ Iklan Shopee (7 hari pertama, maks 1×/hari, ubah bertahap ±20%): https://seller.shopee.co.id/edu/article/16276
- FAQ GMV Max (edit ROAS → masuk fase pembelajaran lagi): https://iklan.shopee.co.id/learn/faq/573/2031
- Risiko over-delivery & praktik terbaik: https://iklan.shopee.co.id/learn/faq/573/2255
- Rekomendasi ROAS & evaluasi 7–14 hari: https://ads.shopee.sg/learn/faq/519/2015
