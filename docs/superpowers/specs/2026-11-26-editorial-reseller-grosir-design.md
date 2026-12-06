# Rancangan: Katalog editorial reseller dan grosir

Status: disetujui untuk preview lokal.

## Tujuan

Adaptasikan pengalaman katalog fashion pada video ke halaman reseller dan grosir, lalu sediakan preview lokal agar tampilannya bisa ditinjau sebelum dipublikasikan.

## Pendekatan

- **Penyegaran visual:** satu hero editorial produk unggulan dan perapian header/katalog. Perubahan kecil, alur belanja tetap seperti sekarang.
- **Carousel dengan detail cepat (direkomendasikan):** hero berganti mengikuti produk katalog; detail cepat membuka pemilih varian/jumlah yang ada. Lebih dekat ke video dan mencakup interaksi belanja.

Pendekatan kedua dipilih atas permintaan pengguna. Implementasi hanya ditujukan untuk preview lokal dan tinjauan; publikasi akan menjadi langkah terpisah.

## Rancangan perilaku

- Kedua halaman memakai tampilan editorial responsif yang sama: foto produk unggulan, nama dan harga, kontrol slide, lalu filter dan katalog.
- Maksimal lima produk bergambar ditampilkan sebagai slide, menggunakan foto produk dari API katalog. Navigasi bisa lewat tombol dan indikator slide; autoplay mengikuti panduan landing proyek, berhenti saat fokus/hover, dan dinonaktifkan untuk preferensi reduced motion.
- Aksi “Pilih produk” membuka pemilih foto/warna/ukuran dan jumlah yang sudah ada. Stok dan harga tetap berasal dari produk; pilihan warna/ukuran hanya menjadi keterangan pesanan. Penambahan ke keranjang dan proses checkout memakai alur yang ada.
- Konten dan aturan tetap sesuai katalog: grosir mengikuti minimum order cabang dan pesan WhatsApp; reseller tanpa minimum order, dengan akun dan pengiriman pesanan ke sistem. Teks minimum di dialog mengikuti aturan katalog aktif.
- Jika tidak ada foto produk yang tersedia, hero dan kontrol carousel disembunyikan agar tidak menampilkan panel kosong.

## Batas dan ukuran berhasil

Perubahan berpusat pada `frontend/app/LandingClient.js`; props halaman reseller/grosir, URL, metadata SEO, detail produk, backend, dan alur pembayaran tidak berubah. Tidak ada aset eksternal atau library baru. Preview berhasil bila kedua katalog lokal menampilkan hero yang sesuai, kontrol keyboard/touch bekerja, dan tambah ke keranjang tetap memeriksa stok serta aturan minimum masing-masing.

## Panggilan desain

Komponen katalog bersama dipertahankan agar kedua domain konsisten. Layout hero dua kolom di desktop berubah menjadi foto lalu panel produk di ponsel. Foto memakai aset katalog yang tersedia; belum ada aset kampanye baru yang disertakan.
