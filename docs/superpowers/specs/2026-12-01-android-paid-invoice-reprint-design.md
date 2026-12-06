# Desain: Cetak ulang invoice lunas di Android

## Tujuan

Di detail transaksi Android, pisahkan dua aksi. **Cetak Ulang Struk** tetap mencetak langsung ke printer thermal. **Cetak Ulang Invoice** menghasilkan gambar dengan desain yang saat ini dipakai untuk share invoice dan watermark **PAID / LUNAS** di tengah.

## Cakupan dan batasan

- Ambil detail dari transaksi tersimpan.
- Cetak Ulang Struk tetap memakai printer thermal Bluetooth dan tidak berubah.
- Cetak Ulang Invoice merender PNG lalu membuka alur share Android yang sudah dipakai invoice.
- Invoice ber-watermark hanya tersedia untuk transaksi berstatus `completed`.
- Alur share invoice untuk tagihan sebelum dibayar tetap tanpa watermark.
- Tidak mengubah API/backend atau menambah dependensi.
- Watermark menjadi bagian dari gambar invoice yang dihasilkan.

## Pendekatan

- **Hasilkan PNG dan buka Android share sheet (dipilih):** sesuai arahan, memakai desain invoice yang ada dan memudahkan gambar disimpan atau diteruskan.
- **Cetak bitmap langsung ke printer thermal:** tidak sesuai untuk aksi invoice yang diminta menghasilkan gambar.

## Implementasi

Gunakan detail transaksi tersimpan untuk membentuk `InvoicePayload`, render invoice menjadi PNG melalui alur gambar invoice yang ada, gambar watermark semi-transparan **PAID / LUNAS** di bagian tengah, lalu bagikan PNG melalui Android share sheet. Tampilkan aksi ini hanya untuk transaksi berstatus `completed`. Pastikan loader cache offline mengembalikan payload struk yang sama dengan jalur online. Tambahkan aksi terpisah pada detail transaksi tanpa mengubah fungsi Cetak Ulang Struk.

## Arahan visual

“PAID / LUNAS” tampil sebagai satu watermark besar dan semi-transparan di tengah invoice.
