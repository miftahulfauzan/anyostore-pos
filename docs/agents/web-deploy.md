# Web — halaman, komponen, desain UI, deploy & CI/CD

> Dipindahkan utuh dari `AGENTS.md` (2026-11-20) agar AGENTS.md ringkas dan cepat dibaca agent. Isi tidak diubah.

## Frontend

### Pages (`frontend/app/`)

| Route | File | Catatan |
|-------|------|---------|
| `/` | `page.js` + `catalog/HomeCatalog.js` | Pilihan Denim, tautan Grosir, Reseller, dan login staf |
| `/produk/[id]` | `produk/[id]/page.js` | Detail produk (public) |
| `/login` | `login/page.js` | Login POS |
| `/pos` | `pos/page.js` | Kasir |
| `/history` | `history/page.js` | Riwayat + retur/batal |
| `/products` | `products/page.js` | Daftar produk + tombol **Kelola Kategori** (modal `CategoryManager`: tambah/ubah/hapus/urutan) |
| `/products/new` | `products/new/page.js` | Tambah produk |
| `/products/[id]/edit` | `products/[id]/edit/page.js` | Edit produk + media + varian |
| `/inventory` | `inventory/page.js` + `stock-view.js` | Stok per produk/varian dalam matriks gudang (desktop) atau kartu (mobile), foto produk, total/agregat, filter cabang/kategori, dan edit posisi rak per gudang |
| `/inventory/movements` | `inventory/movements/page.js` | Riwayat stok (card list) |
| `/inventory/mutations` | `inventory/mutations/page.js` | Mutasi stok: form transaksi (tanggal, batch/nota, toko, gudang, keterangan) + katalog grid (foto, stok per gudang, warna) + keranjang; dropdown channel untuk keluar |
| `/inventory/transfers` | `inventory/transfers/page.js` | Transfer stok antar gudang/cabang (auto-buat produk di tujuan) |
| `/inventory/{barcodes,opname}` | ... | Cetak barcode, opname dengan snapshot stok/revision agar konflik terdeteksi, serta riwayat opname yang dapat dibuka untuk melihat detail per item; Owner dapat memilih gudang lintas cabang, sementara role lain tetap cabang akun |
| `/inventory/dashboard` | `inventory/dashboard/page.js` + `dashboard/WarehouseDashboard.js` | Dashboard stok terpisah dari dasbor penjualan; Owner dapat melihat agregat atau memilih satu toko/gudang, manager/admin melihat cabang akunnya |
| `/finance` | `finance/page.js` | Keuangan (tab: Ringkasan Laba Rugi / Pengeluaran / Pemasukan) |
| `/reports` | `reports/page.js` | Laporan (owner pilih toko) |
| `/reports/tax` | `reports/tax/page.js` | PPN/Faktur/PPh23 |
| `/finance` | `finance/page.js` | Keuangan (tab: Ringkasan / Pengeluaran / Pemasukan) |
| `/settings` | `settings/page.js` | Pengaturan + cabang + kategori |
| `/commissions` | `commissions/page.js` | Komisi staf (owner) |
| `/users` | `users/page.js` | Pegawai (owner) |
| `/dashboard` | `dashboard/page.js` + `dashboard/OlseraDashboardSections.js` | Dasbor penjualan mengikuti desain dashboard APK (2026-11-22): kartu Ringkasan toko dengan hero Penjualan + tile Pesanan/Produk/Laba, grafik Penjualan + rincian, Produk terlaris berperingkat, Stok rendah berstatus. Web/PWA meniru APK, bukan sebaliknya; role gudang tetap melihat dashboard operasional gudang |
| `/profile` | `profile/page.js` | Akun |
| `/account-switcher` | `account-switcher/page.js` | **Ganti Akun** (2026-11-24): akun aktif + sampai 8 akun tersimpan, pindah akun, simpan akun aktif, hapus akun. Semua role (termasuk gudang). Saat menambah akun dari akun yang belum diingat muncul dialog tiga pilihan: **Simpan & lanjut** / **Lanjut tanpa menyimpan** / **Batal**. Menghapus akun aktif mengakhiri sesi lalu kembali ke `/login`. Hanya metadata akun yang dikirim server; token tetap di cookie HttpOnly. |
| `/receipt/[id]` | `receipt/[id]/page.js` | Resi |
| `/operations`, `/customers`, `/promotions` | ... | Operasional, pelanggan (termasuk ekspedisi), promo |

### Components (`frontend/app/components/`)

- `AppShell.js` — layout sidebar fixed + collapsible (localStorage `pos_sidebar_collapsed`), menu per role
- `SafeImage.js` — img dengan fallback 404 (tidak infinite loop)
- `FloatingWA.js` — tombol WA mengambang multi-admin
- `CategoryManager.js` — CRUD kategori (dipakai di `/settings` dan modal "Kelola Kategori" di `/products`; prop `embedded` melepas panel+judulnya saat di modal, `onChange` memicu muat ulang daftar produk)
- `NotificationCenter.js`, `BarcodeLabel.js`

### Login & sesi web (2026-11-24)

- `/login` memeriksa `GET /api/auth/me` sebelum menampilkan form: sesi yang masih sah langsung diarahkan ke `/dashboard` (owner & gudang) atau `/pos` (role lain). Form tetap tersedia saat 401 atau jaringan gagal — jangan blokir login karena pengecekan gagal.
- Checkbox **Ingat akun ini** default **tidak** dicentang dan mengirim `remember_account` pada mode password maupun PIN. Bila batas 8 akun tercapai, login tetap berhasil dan pengguna diberi tahu `account_saved: false`.
- Tombol **Keluar** di sidebar membuka dialog dua pilihan: **Keluar saja (akun tersimpan)** (`preserve_saved`) atau **Keluar & hapus akun ini** (`remove_saved`), setelah peringatan pekerjaan belum tersimpan.
- `AppStateProvider` hanya mengosongkan sesi di root publik `/`, bukan di `/login`, supaya deteksi sesi bisa bekerja.

Semua pemakaian `SafeImage` wajib mengimpor komponen tersebut secara eksplisit. `stock-view.js` pernah menyebabkan halaman stok gagal render (`ReferenceError: SafeImage is not defined`, yang dapat muncul sebagai React error #418); regression test frontend menjaga import ini tetap ada.

## Desain UI

### Beranda dan katalog publik
- Beranda, Grosir, dan Reseller langsung menampilkan koleksi di bawah header, tanpa banner. Header dan footer memakai `catalog/CatalogChrome.js`.
- Beranda menampilkan hingga empat produk terbaru dari katalog Grosir, dengan prioritas pada produk yang punya foto.
- Grosir dan Reseller memakai `LandingClient.js`. Pencarian, kategori, pengurutan, serta keranjang berada di area atas. Minimum order Grosir ditampilkan di bawah judul dan Reseller menyediakan tautan Lacak Pesanan.
- Setelan Toko → Landing & aturan memisahkan pilihan sumber katalog per situs (khusus owner) dari aturan per toko. Beranda memakai sumber Grosir. Bawaan sumber adalah Gudang Utama dan toko dengan slug `reseller`. Rekening pesan WhatsApp Grosir, minimum Reseller, durasi reservasi, urutan awal, jumlah produk beranda, serta prioritas foto dapat diatur di toko sumber.
- DM Sans, latar putih hangat, aksen denim. Foto produk 1:1, empat kolom di desktop dan dua kolom sampai 680px.

### Detail produk
- DM Sans + Instrument Serif (hanya di heading)
- SVG icons, tanpa emoji
- Deskripsi full-width di bawah grid
- Foto `objectFit: cover` + transform kalau diatur

## Deploy & CI/CD

### Workflow
1. Push ke `main` menjalankan `.github/workflows/ci.yml` untuk web. `.github/workflows/mobile.yml` hanya dipicu push `main` yang mengubah `mobile/**`, atau manual; PR tetap menjalankan analisis mobile tanpa APK. CI web menjalankan backend test serialized (`npm test -- --test-concurrency=1`), audit, regression/release tests, dan frontend build. Job analyzer mobile boleh `continue-on-error`; APK diunggah sebagai artifact dan tidak menjadi bagian dari gate deploy web.
2. Setelah CI web sukses, `.github/workflows/deploy.yml` memverifikasi CI untuk exact full 40-character SHA. Deploy kemudian mengirim `scripts/deploy/release.sh` melalui SSH; script memperoleh lock, memastikan checkout VPS bersih, fetch `origin/main`, memastikan SHA ada di history, checkout detached ke SHA, menjalankan migrasi one-off, build dengan tag SHA, merecreate backend/frontend/Shopee dashboard, menghapus lalu membuat ulang Caddy, memvalidasi konfigurasi Caddy serta health endpoint ketiganya, menunggu health `running healthy` dengan revision yang sama, lalu memverifikasi HTTPS publik `/api/health` dan `/version` pada domain aplikasi serta health Shopee di `shopee.anyostore.id`. Deploy otomatis tidak menerima release lama yang sudah terlewati; retry/rollback harus memakai workflow manual dengan SHA penuh. Caddy produksi berjalan dengan host network dan meneruskan ke port loopback stabil `127.0.0.1:3001` (backend), `127.0.0.1:3000` (frontend), serta `127.0.0.1:4173` (Shopee dashboard); port aplikasi hanya bind ke loopback host.
3. Jika verifikasi lokal VPS berhasil tetapi verifikasi publik gagal, cek image/revision container, nama container live, dan routing Caddy sebelum retry. Jangan menganggap deploy selesai hanya karena `docker compose up` sukses.
4. Caddy handle HTTPS otomatis (Let's Encrypt).

### Docker compose production
- `db` (mysql:8.4, initdb.d = semua migration), `backend`, `frontend`, `shopee-dashboard`, `caddy`
- Backend/frontend live memakai nama tetap `anyostore-backend-live` dan `anyostore-frontend-live`; image aplikasi ditag dengan exact `RELEASE_SHA` dan label OCI `org.opencontainers.image.revision` yang sama. Jangan menyimpulkan release dari nama project Compose lama (`anyostore-pos-backend-1`/`anyostore-pos-frontend-1`) saja.
- Backend entrypoint: `node scripts/migrate.js || true; node scripts/fix-clone-paths.js || true; node src/index.js`
- Frontend build arg: `NEXT_PUBLIC_API_URL=/api`
- Caddy route: `/api/*` dan `/uploads/*` → `127.0.0.1:3001`, sisanya → `127.0.0.1:3000`; Caddy memakai `network_mode: host`, sedangkan backend/frontend hanya bind ke loopback host.

### Shopee Growth Advisor

- Aplikasi berjalan terpisah di `https://shopee.anyostore.id`, container `anyostore-shopee-dashboard-live`, image `anyostore-pos-shopee-dashboard:$RELEASE_SHA`, dan port host `127.0.0.1:4173`. Token Shopee disimpan terenkripsi pada volume `shopee_dashboard_data`; data ini tidak memakai database POS.
- DNS `shopee` harus mengarah ke VPS yang menjalankan Caddy dan container POS. Caddy mendapatkan sertifikat HTTPS untuk subdomain ini dan meneruskan trafik ke port 4173.
- Di Shopee Open Platform, isi **Test Redirect URL Domain** dengan origin saja: `https://shopee.anyostore.id`. Field tersebut tidak menerima path callback. Aplikasi mengirim URL callback lengkap sebagai `redirect_uri`: `https://shopee.anyostore.id/api/auth/callback`; nilai `SHOPEE_REDIRECT_URL` di bawah harus sama persis.
- Tambahkan variabel berikut ke `/home/ubuntu/anyostore-pos/.env.production` di VPS. Jangan menaruh nilai asli di repo, issue, log, atau CI:

  ```dotenv
  SHOPEE_API_BASE=https://openplatform.sandbox.test-stable.shopee.sg
  SHOPEE_AUTH_BASE=https://open.sandbox.test-stable.shopee.com
  SHOPEE_PARTNER_ID=<Partner ID>
  SHOPEE_PARTNER_KEY=<Partner Key>
  SHOPEE_REDIRECT_URL=https://shopee.anyostore.id/api/auth/callback
  SHOPEE_DASHBOARD_USERNAME=<username dashboard>
  SHOPEE_DASHBOARD_PASSWORD=<password minimal 12 karakter>
  SHOPEE_REVIEW_USERNAME=<akun sementara reviewer, opsional>
  SHOPEE_REVIEW_PASSWORD=<password terpisah minimal 12 karakter>
  SHOPEE_REVIEW_EXPIRES_AT=<tanggal kedaluwarsa ISO-8601 UTC>
  SHOPEE_SESSION_SECRET=<secret acak minimal 32 byte>
  SHOPEE_TOKEN_ENCRYPTION_KEY=<hasil openssl rand -base64 32>
  ```

  Buat nilai acak di VPS dengan `openssl rand -base64 32`; gunakan hasil terpisah untuk `SHOPEE_SESSION_SECRET` dan `SHOPEE_TOKEN_ENCRYPTION_KEY`. Compose menolak start bila Partner ID/Key, URL callback, atau kredensial dan kunci dashboard belum ada. URL API dan otorisasi di atas memakai sandbox sampai aplikasi Shopee disetujui untuk produksi.
- Setelah rilis berhasil dan konfigurasi VPS diisi, masuk di subdomain memakai kredensial dashboard, lalu pilih **Hubungkan Shopee** untuk menyelesaikan otorisasi toko. Login dashboard hanya berlaku untuk aplikasi ini dan tidak membagikan sesi POS.
- Akun Go Live reviewer terpisah dari admin, berumur sesi maksimal 4 jam, dan hanya dapat melihat data demo. Endpoint status menyembunyikan status toko untuk reviewer; mereka tidak dapat memulai OAuth atau membaca data toko. Isi ketiga variabel `SHOPEE_REVIEW_*` hanya selama masa peninjauan, lalu hapus nilainya dari `.env.production` dan recreate container untuk mencabut akses. Jangan simpan password reviewer di repo, issue, atau log.

### Laporan vs Dashboard tidak boleh duplikat (2026-11-24)

Dashboard dan halaman Laporan **memakai komponen dan endpoint yang sama** untuk bagian atas (`OlseraDashboardSections` + `/reports/overview`: Ringkasan toko, Penjualan, Produk terlaris, Stok rendah). Karena itu halaman Laporan **tidak** mengulanginya di layar: `reports/page.js` membungkus ringkasan dengan `.reports-summary-print-only`, dan `globals.css` menyembunyikannya lewat `@media screen` sehingga **cetak/PDF tetap lengkap**. Halaman Laporan dimulai dari `ReportDetailAccordions` ("Laporan detail") lalu `ReportClosingPanel`. Jangan mengembalikan ringkasan ke layar Laporan tanpa alasan baru — itu menduplikasi Dashboard. Regresi: `frontend/test/reports-no-dashboard-duplicate.test.cjs`.
