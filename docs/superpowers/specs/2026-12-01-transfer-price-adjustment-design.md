# Penyesuaian Harga Produk Saat Transfer

## Tujuan

Saat transfer antarcabang membuat katalog produk baru, harga di tujuan mengikuti selisih harga cabang yang sudah disepakati: Basik dan semua cabang bertipe gudang satu kelompok; Blok B Rp45.000 lebih tinggi.

## Perilaku

- Perubahan hanya berlaku saat endpoint transfer antartoko membuat produk baru karena produk belum ditemukan di tujuan.
- Dari Basik/gudang ke toko Blok B, tambahkan Rp45.000 pada harga dasar produk dan setiap harga grosir aktif yang disalin.
- Dari Blok B ke Basik/gudang, kurangi Rp45.000 pada kedua jenis harga tersebut; hasil tidak boleh negatif, sehingga harga dibatasi minimum Rp0.
- Produk yang sudah ada di tujuan tetap memakai harganya sendiri. Harga pokok dan harga varian tidak diubah; harga varian bukan sumber harga jual.
- Transfer antarcabang lain tidak mengubah harga.

## Pendekatan

Terapkan aturan di jalur transfer antartoko yang sudah membuat produk tujuan. Kenali Blok B dari nama cabang yang mengandung “Blok B” dan tipe toko; kenali kelompok dasar dari nama cabang yang mengandung “Basik” atau tipe gudang. Ini memakai metadata cabang yang sudah ada dan tidak memerlukan migrasi atau layar setelan baru.

## Batasan

Harga tetap memakai backend/src/money.js. Transfer gudang dalam cabang, produk yang sudah ditemukan di tujuan, dan jalur tulis stok tetap mengikuti perilaku saat ini.
