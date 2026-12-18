const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const invoice = read('app/lib/invoice-image.js');
const pos = read('app/pos/page.js');
const receipt = read('app/receipt/[id]/page.js');
const styles = readAllCss();
const printer = fs.readFileSync(path.join(root, '..', 'backend', 'src', 'routes', 'printer.js'), 'utf8');
const receiptData = fs.readFileSync(path.join(root, '..', 'backend', 'src', 'receipt-data.js'), 'utf8');
const customers = read('app/customers/page.js');

test('PWA merender invoice 3:4 dan membagikannya', () => {
  assert.match(invoice, /const OUTPUT_WIDTH = 1080;/);
  assert.match(invoice, /const OUTPUT_HEIGHT = 1440;/);
  assert.match(invoice, /navigator\.canShare/);
  assert.match(invoice, /navigator\.share\(\{ files: \[file\]/);
  // Fallback unduh bila Web Share API tidak mendukung file.
  assert.match(invoice, /link\.download = file\.name/);
});

test('aturan isi invoice sama dengan Android', () => {
  assert.match(invoice, /showsAnyostoreBrand/);
  assert.match(invoice, /instagramFor/);
  assert.match(invoice, /'@basik.pgmta'/);
  assert.match(invoice, /'@anyostore'/);
  // Hanya Blok B / Toko B yang memakai @anyostore (selain BASIK).
  assert.match(invoice, /name\.includes\('BLOK B'\)/);
  assert.match(invoice, /0042813603/);
  assert.match(invoice, /1640000929465/);
  assert.match(invoice, /Miftahul Fauzan/);
  assert.match(invoice, /cek produk kami lainnya grosir\.anyostore\.id/);
  assert.doesNotMatch(invoice, /tidak dapat ditukar/);
  assert.match(invoice, /if \(paidWatermark\)/);
  assert.match(invoice, /PAID \/ LUNAS/);
});

test('POS dan riwayat membuka alur struk pratinjau dan invoice lunas yang terpisah', () => {
  assert.match(pos, /receipt_preview: true/);
  assert.match(pos, /Cetak pratinjau struk/);
  assert.match(read('app/history/page.js'), /selected\.status === 'completed'[\s\S]*\?invoice=paid/);
  assert.match(receipt, /data\.status === 'completed'/);
  assert.match(receipt, /paid-invoice-paper/);
  assert.match(receipt, /Cetak invoice lunas/);
  assert.match(receipt, /createInvoiceCanvas\(/);
  assert.match(receipt, /selector: '\.paid-invoice-paper'/);
});

test('harga per pcs dan qty invoice berwarna hitam seperti nama barang', () => {
  // Nilai harga/pcs dan qty memakai INK (sama dengan nama barang dan jumlah),
  // bukan abu-abu, supaya terbaca saat invoice dibagikan.
  const rows = invoice.slice(invoice.indexOf('const rows = Array.isArray(payload.items)'));
  assert.match(rows, /ctx\.fillStyle = INK;\s*\n\s*ctx\.font = font\(20, 600\);/);
  assert.match(rows, /ctx\.fillStyle = INK;\s*\n\s*ctx\.font = font\(24, 600\);/);
});

test('tombol bagikan ada di POS dan halaman struk', () => {
  assert.match(pos, /shareInvoiceDraft/);
  assert.match(pos, /transactions\/invoice-preview/);
  assert.match(pos, /className="pos-share-invoice"/);
  assert.match(receipt, /Bagikan Invoice/);
  assert.match(receipt, /shareInvoiceImage\(/);
  assert.match(styles, /\.pos-cart-footer \.pos-share-invoice/);
  // Struk mengirim seluruh setelan cabang (kecuali rahasia) sehingga nomor
  // WhatsApp admin dan template struk ikut terbaca. Query-nya kini di
  // receipt-data.js karena dipakai bersama halaman resi dan POS.
  assert.match(receiptData, /FROM store_settings WHERE branch_id = \?/);
  assert.match(receiptData, /daily_email_api_key/);
  assert.match(printer, /loadReceiptPayload/);
});

test('invoice menampilkan harga per pcs pada tiap barang', () => {
  // Satu baris 4 kolom: BARANG | HARGA/PCS | QTY | JUMLAH.
  assert.match(invoice, /HARGA\/PCS/);
  assert.match(invoice, /const colPrice = colQty - 250;/);
  assert.match(invoice, /const colQty = amountLeft - 56;/);
  // Uang invoice memakai spasi setelah Rp, mis. "Rp 85.000/pcs".
  assert.match(invoice, /const money = \(value\) => 'Rp ' \+/);
  assert.match(invoice, /\$\{money\(item\.price\)\}\/pcs/);
  assert.match(invoice, /fitText\(ctx, item\.name/);
  // Alamat toko bisa sampai 3 baris dan diambil dari info toko.
  assert.match(invoice, /\.slice\(0, 3\)/);
  // Tanggal invoice tanpa jam.
  assert.doesNotMatch(invoice, /\\u00b7 \$\{hh\}\.\$\{mm\}/);
  // Jarak ke blok rekening dibatasi agar tidak menyisakan lubang besar.
  assert.match(invoice, /Math\.min\(140, Math\.max\(36,/);
});

test('setiap pemakai modul invoice benar-benar mengimpornya', () => {
  // Regression: pos/page.js sempat memakai shareInvoiceImage tanpa import
  // sehingga muncul "shareInvoiceImage is not defined" saat tombol diklik.
  for (const file of ['app/pos/page.js', 'app/receipt/[id]/page.js']) {
    const source = read(file);
    assert.match(source, /from '(\.\.\/)+lib\/invoice-image'/, `${file} belum mengimpor modul invoice`);
    for (const name of ['shareInvoiceImage', 'storePhones', 'instagramFor', 'customerTierLabel', 'invoiceDate']) {
      assert.match(source, new RegExp(`\\b${name}\\b`), `${file} tidak memakai ${name}`);
    }
  }
});

test('invoice share menampilkan blok PENGIRIMAN dari data pelanggan', () => {
  assert.match(invoice, /PENGIRIMAN/);
  assert.match(invoice, /payload\.customerName/);
  assert.match(invoice, /payload\.customerPhone/);
  assert.match(invoice, /payload\.customerAddress/);
  assert.match(invoice, /payload\.expedition/);
  // Blok hanya dicetak kalau ada ekspedisi/no HP/alamat.
  assert.match(invoice, /const hasShipping =/);
  // POS dan halaman struk mengirim data pelanggan ke invoice.
  for (const source of [pos, receipt]) {
    assert.match(source, /customerName:/);
    assert.match(source, /customerPhone:/);
    assert.match(source, /customerAddress:/);
    assert.match(source, /expedition:/);
  }
  assert.match(customers, /customer-expedition-options/);
  assert.match(customers, /Ekspedisi/);
  assert.match(receiptData, /c\.expedition AS customer_expedition/);
});

test('share invoice memakai pelanggan & catatan terbaru', () => {
  // POS mengambil ulang pelanggan sebelum membuat gambar supaya ekspedisi/
  // alamat yang baru diubah di CRM ikut terpakai.
  assert.match(pos, /\/customers\/\$\{Number\(customerId\)\}/);
  assert.match(pos, /customerBody\.data/);
  // Halaman struk juga mengirim catatan transaksi ke generator invoice.
  assert.match(receipt, /notes: data\.notes \|\| ''/);
});
