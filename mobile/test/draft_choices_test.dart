import 'package:flutter_test/flutter_test.dart';
import 'package:pos_pakaian_mobile/src/pos_page.dart';

void main() {
  test('draft server yang sama dengan snapshot lokal tidak diduplikasi', () {
    final local = <String, dynamic>{
      'client_hold_id': 'hold-1',
      'items': [
        {'product_id': 10, 'name': 'A104', 'price': 145000, 'qty': 2},
      ],
    };
    final choices = draftChoices(
      localDraft: local,
      pending: [
        {'id': 7, 'client_hold_id': 'hold-1', 'items': []},
        {'id': 8, 'client_hold_id': 'hold-2', 'items': []},
      ],
    );

    expect(choices, hasLength(2));
    expect(choices.first['source'], 'local');
    expect(choices.last['source'], 'server');
    expect((choices.last['pending'] as Map)['id'], 8);
  });

  test('tanpa snapshot lokal semua draft server tetap tampil', () {
    final choices = draftChoices(
      pending: [
        {'id': 7, 'client_hold_id': 'hold-1'},
        {'id': 8, 'client_hold_id': 'hold-2'},
      ],
    );
    expect(choices, hasLength(2));
    expect(choices.every((row) => row['source'] == 'server'), isTrue);
  });

  test('draft lokal tanpa client_hold_id tidak menyembunyikan draft server',
      () {
    final choices = draftChoices(
      localDraft: <String, dynamic>{
        'items': [
          {'product_id': 10, 'name': 'A104', 'price': 145000, 'qty': 2},
        ],
      },
      pending: [
        {'id': 8, 'client_hold_id': 'hold-2'},
      ],
    );
    expect(choices, hasLength(2));
  });

  test('draft perangkat dan server diurutkan paling baru di atas', () {
    final choices = draftChoices(
      localDrafts: [
        {
          'local_draft_id': 'local-new',
          'client_hold_id': 'hold-local-new',
          'saved_at': '2026-12-08T11:49:00.000',
          'items': [],
        },
        {
          'local_draft_id': 'local-old',
          'client_hold_id': 'hold-local-old',
          'saved_at': '2026-12-05T10:06:00.000',
          'items': [],
        },
      ],
      pending: [
        {
          'id': 20,
          'client_hold_id': 'hold-server-newest',
          'held_at': '2026-12-08T13:10:00.000',
          'items': [],
        },
        {
          'id': 19,
          'client_hold_id': 'hold-server-mid',
          'held_at': '2026-12-08T07:40:00.000',
          'items': [],
        },
      ],
    );

    expect(choices, hasLength(4));
    expect((choices[0]['pending'] as Map)['id'], 20);
    expect((choices[1]['draft'] as Map)['local_draft_id'], 'local-new');
    expect((choices[2]['pending'] as Map)['id'], 19);
    expect((choices[3]['draft'] as Map)['local_draft_id'], 'local-old');
  });
}
