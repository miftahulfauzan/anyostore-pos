import 'package:flutter_test/flutter_test.dart';
import 'package:pos_pakaian_mobile/src/receipt_layout.dart';

/// Struk pratinjau dari halaman Pembayaran: kepala invoice ikut dicetak,
/// tetapi belum ada pembayaran (tanpa nomor invoice, tanpa blok bayar).
Map<String, dynamic> _previewReceipt() => <String, dynamic>{
      'preview': true,
      'created_at': '2026-11-24T03:45:00.000Z',
      'transaction_date': '2026-11-24',
      'cashier': 'Anyo',
      'customer_name': 'Umum',
      'items': [
        {
          'product_name': 'A104',
          'quantity': 2,
          'price': 145000,
          'subtotal': 290000,
        },
      ],
      'subtotal': 290000,
      'discount': 10000,
      'grand_total': 280000,
      'store': <String, dynamic>{
        'printer_size': '58',
        'store_name': 'ANYOSTORE',
        'store_address': 'Jl. Mawar 1',
        'receipt_show_wa': 'false',
        'receipt_show_payment': 'true',
        'receipt_show_paid': 'true',
        'receipt_show_change': 'true',
      },
    };

String _linesOf(Map<String, dynamic> receipt) =>
    ReceiptLayout.fromReceipt(receipt)
        .build(receipt)
        .map((line) => line.text.trim())
        .join('\n');

void main() {
  final preview = _previewReceipt();
  final text = _linesOf(preview);

  test('pratinjau mencetak penanda belum dibayar', () {
    expect(text, contains('PRATINJAU - BELUM DIBAYAR'));
    expect(text, contains('BUKAN BUKTI PEMBAYARAN'));
  });

  test('pratinjau tidak mencetak nomor invoice', () {
    expect(text, isNot(contains('INV-')));
    expect(text, isNot(contains('Invoice')));
  });

  test('pratinjau tidak mencetak blok pembayaran', () {
    expect(text, isNot(contains('Dibayar')));
    expect(text, isNot(contains('Kembalian')));
    expect(text, isNot(contains('Tunai')));
    expect(text, isNot(contains('QRIS')));
  });

  test('pratinjau tetap memuat kepala invoice dan total', () {
    expect(text, contains('ANYOSTORE'));
    expect(text, contains('Jl. Mawar 1'));
    expect(text, contains('280.000'));
  });

  test('struk biasa tidak memakai penanda pratinjau', () {
    final normal = Map<String, dynamic>.from(preview)..remove('preview');
    final normalText = _linesOf(normal);
    expect(normalText, isNot(contains('PRATINJAU')));
    expect(normalText, isNot(contains('BUKAN BUKTI PEMBAYARAN')));
    expect(normalText, contains('Dibayar'));
  });
}
