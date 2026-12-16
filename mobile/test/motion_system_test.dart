import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_pakaian_mobile/src/app_ui.dart';
import 'package:pos_pakaian_mobile/src/task_ui.dart';

void main() {
  testWidgets('PressScale mengecilkan ke 0.96 saat ditekan dan tetap meneruskan tap',
      (tester) async {
    var tapped = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: PressScale(
              child: InkWell(
                onTap: () => tapped = true,
                child: const SizedBox(width: 120, height: 48, child: Text('Tekan')),
              ),
            ),
          ),
        ),
      ),
    );

    final gesture = await tester.startGesture(tester.getCenter(find.text('Tekan')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    final scaled = tester
        .widgetList<Transform>(find.byType(Transform))
        .any((t) => (t.transform.storage[0] - 0.96).abs() < 0.02);
    expect(scaled, isTrue);

    await gesture.up();
    await tester.pumpAndSettle();
    expect(tapped, isTrue);
  });

  testWidgets('Entrance mendukung stagger delay dan menghormati disableAnimations',
      (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: Entrance(
            delay: Duration(milliseconds: 50),
            child: Text('Item Stagger'),
          ),
        ),
      ),
    );

    await tester.pump(const Duration(milliseconds: 20));
    final initialOpacity = tester.widget<Opacity>(find.byType(Opacity)).opacity;
    expect(initialOpacity, 0.0);

    await tester.pumpAndSettle();
    final settledOpacity = tester.widget<Opacity>(find.byType(Opacity)).opacity;
    expect(settledOpacity, 1.0);

    await tester.pumpWidget(
      const MediaQuery(
        data: MediaQueryData(disableAnimations: true),
        child: MaterialApp(
          home: Scaffold(
            body: Entrance(
              delay: Duration(milliseconds: 50),
              child: Text('Reduced Motion'),
            ),
          ),
        ),
      ),
    );
    expect(find.text('Reduced Motion'), findsOneWidget);
    expect(find.byType(Opacity), findsNothing);
  });

  testWidgets('AppSelectField membuka dropdown dari tombol pemicu', (tester) async {
    String? picked;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(24),
            child: AppSelectField<String>(
              value: 'a',
              items: const [
                DropdownMenuItem(value: 'a', child: Text('Toko A')),
                DropdownMenuItem(value: 'b', child: Text('Toko B')),
              ],
              onChanged: (v) => picked = v,
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Toko A'));
    await tester.pumpAndSettle();
    expect(find.text('Toko B'), findsOneWidget);

    await tester.tap(find.text('Toko B'));
    await tester.pumpAndSettle();
    expect(picked, 'b');
  });
}
