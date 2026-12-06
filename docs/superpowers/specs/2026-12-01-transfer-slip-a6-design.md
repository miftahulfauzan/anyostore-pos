# Desain Slip Transfer Stok A6

## Tujuan

Hasil cetak transfer harus menjadi slip A6 yang ringkas dan tetap mudah dicocokkan dengan semua barang yang dikirim. PDF contoh saat ini menjadi A4 dan menyisakan halaman pertama hampir kosong sebelum daftar barang dimulai.

## Sasaran

- Cetak pada A6 portrait tanpa mengubah ukuran cetak laporan A4 lain.
- Pertahankan nomor transfer, tanggal, status, admin, lokasi asal dan tujuan, catatan, total, serta semua rincian barang masuk.
- Rapikan barang menjadi baris padat: nama dan jumlah pada baris utama, warna bila tersedia serta stok sebelum→sesudah sebagai detail pendamping; SKU tidak dicetak.
- Hilangkan nama cabang/gudang berulang di setiap barang karena lokasi tujuan sudah tercantum di header.
- Untuk transfer panjang, setiap halaman mengulang nomor transfer dan judul kolom; satu baris barang tidak terpotong.

## Batasan

- Gunakan data riwayat yang sudah dimuat; tidak ada endpoint, perubahan data transfer, atau perubahan alur transfer.
- Perubahan hanya pada lembar cetak dan CSS-nya; riwayat transfer di layar tidak berubah.
- Semua barang tetap dicetak, sehingga transfer berisi banyak produk menghasilkan beberapa halaman A6.
- Aturan `@page` A4 laporan tidak boleh lagi menimpa ukuran A6 khusus transfer.

## Pendekatan

1. **Slip item ringkas dengan semua barang (dipilih pengguna):** A6, metadata ringkas, semua item dengan jumlah menonjol dan stok sebelum-sesudah tanpa SKU; header item dan nomor transfer berulang saat halaman berganti. Tetap perlu beberapa lembar untuk daftar panjang, tetapi tiap lembar tetap terbaca dan bisa dikenali.
2. **Slip ringkasan satu halaman:** hanya nomor, rute, total, dan catatan. Lebih singkat, tetapi tidak bisa dipakai untuk mencocokkan barang satu per satu.

## Keputusan implementasi

Gunakan pendekatan pertama. Terapkan ukuran A6 lewat page name khusus transfer agar aturan cetak laporan global tetap A4. Ubah daftar masuk menjadi tabel cetak yang dapat terfragmentasi ant halaman, mengulang kepala tabel, dan menjaga setiap baris tetap utuh. SKU dikeluarkan dari lembar cetak sesuai arahan pengguna; nama produk, warna bila tersedia, serta angka stok sebelum/sesudah tetap dicetak.

## Pemeriksaan

Render ulang hasil cetak dan periksa ukuran halaman, ruang kosong, header berulang, keterbacaan baris, serta kelengkapan barang pada transfer panjang. Tidak ada perubahan skema atau API.
