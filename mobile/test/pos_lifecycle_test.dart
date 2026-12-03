import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:pos_pakaian_mobile/src/pos_page.dart';

void main() {
  test('POS observes app lifecycle so cart drafts flush before suspension', () {
    final source = File('lib/src/pos_page.dart').readAsStringSync();
    expect(source, contains('with WidgetsBindingObserver'));
    expect(source, contains('didChangeAppLifecycleState'));
    expect(source, contains('AppLifecycleState.paused'));
  });

  test('Draft payload can be restored into cart items', () {
    final items = cartItemsFromDraft({
      'items': [
        {
          'product_id': 10,
          'name': 'Kemeja Denim',
          'price': 275000,
          'qty': 4,
          'variant_id': null,
        },
      ],
    });

    expect(items, hasLength(1));
    expect(items.single.productId, 10);
    expect(items.single.qty, 4);
    expect(items.single.price, 275000);
  });

  test('POS dibuka dengan keranjang kosong, draft hanya dari aksi Buka Draft',
      () {
    final source = File('lib/src/pos_page.dart').readAsStringSync();
    // Restore otomatis saat katalog dimuat sudah dihapus: keranjang baru harus
    // kosong, draft terakhir menunggu di daftar Draft.
    expect(source, isNot(contains('unawaited(_restoreDraft(branch))')));
    expect(source, isNot(contains('Future<bool> _restoreDraft(')));
    expect(
        source, contains('final localDrafts = await _readLocalDrafts(branch);'));
  });

  test('Draft action reads the local auto-saved cart', () {
    final source = File('lib/src/pos_page.dart').readAsStringSync();
    final draftAction = source.split('Future<void> _resumeCart()').last;
    expect(draftAction, contains('await _readLocalDrafts(branch)'));
    expect(draftAction, contains('draftChoices(localDrafts: reconciledDrafts'));
    expect(source, contains("'source': 'local'"));
  });
}
