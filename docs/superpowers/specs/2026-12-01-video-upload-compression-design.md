# Kompresi Video Produk

## Tujuan

Izinkan pengguna POS mengunggah video produk yang lebih besar dari batas saat ini, lalu simpan versi terkompresi otomatis dengan kualitas gambar sebagai prioritas.

## Perilaku

- Video MP4/WebM sampai 512 MiB dikirim sebagai multipart upload ke endpoint video khusus, bukan sebagai data-base64.
- Backend menyimpan sumber sementara di direktori privat pada disk, memvalidasi tipe/isi, lalu mengubahnya dengan FFmpeg menjadi MP4 H.264/AAC dengan setelan kualitas CRF 22 dan dimensi maksimum 1920 piksel.
- Sekitar 20 MiB adalah sasaran ukuran, bukan batas keras. Jangan menurunkan kualitas hanya untuk mencapai angka tersebut; video panjang boleh menghasilkan file lebih besar.
- Produk tetap dibatasi maksimal satu video. UI menampilkan kemajuan unggah dan status pemrosesan.
- Hanya file hasil yang lolos pemeriksaan dan sudah tersimpan menjadi media produk yang dipertahankan. File sumber sementara dibersihkan otomatis setelah berhasil maupun saat proses gagal; file asli pada perangkat pengguna tidak disentuh.
- Pengolahan berlaku untuk unggah video saat membuat dan mengedit produk. Unggah foto tetap pada jalur yang ada.

## Pendekatan

Gunakan endpoint multipart yang menulis upload ke berkas sementara, lalu jalankan FFmpeg dengan argumen terpisah tanpa shell, validasi hasil dengan ffprobe, dan simpan hasil melalui penyimpanan media yang ada. Ini menghindari membaca sumber ratusan megabyte ke memori dan konsisten antara mode penyimpanan disk dan database.

## Batasan

Video yang sangat panjang dapat tetap lebih besar dari 20 MiB. Ukuran masukan maksimal 512 MiB. File asli server hanya sementara; tidak disimpan sebagai media kedua.
