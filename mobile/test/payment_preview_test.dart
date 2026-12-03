import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_pakaian_mobile/src/payment_sheet.dart';

Widget _host(Widget child) => MaterialApp(
      home: Scaffold(body: SizedBox(height: 900, child: child)),
    );

void main() {
  testWidgets('tombol cetak pratinjau ada di header dan memanggil callback',
      (tester) async {
    var calls = 0;
    await tester.pumpWidget(_host(PaymentSheet(
      grandTotal: 275000,
      onPrintPreview: () async {
        calls++;
        return 'GPRINTER';
      },
    )));
    await tester.pumpAndSettle();

    final button = find.byKey(const ValueKey('payment-print-preview'));
    expect(button, findsOneWidget);

    await tester.tap(button);
    await tester.pumpAndSettle();

    expect(calls, 1);
    expect(find.textContaining('GPRINTER'), findsOneWidget);
  });

  testWidgets('tanpa callback tombol cetak pratinjau tidak ditampilkan',
      (tester) async {
    await tester.pumpWidget(_host(const PaymentSheet(grandTotal: 275000)));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('payment-print-preview')), findsNothing);
  });

  testWidgets('status cetak dibatalkan ditampilkan di sheet', (tester) async {
    await tester.pumpWidget(_host(PaymentSheet(
      grandTotal: 275000,
      onPrintPreview: () async => null,
    )));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('payment-print-preview')));
    await tester.pumpAndSettle();

    expect(find.textContaining('dibatalkan'), findsOneWidget);
  });
}
