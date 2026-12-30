import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_pakaian_mobile/main.dart';
import 'package:pos_pakaian_mobile/src/app_ui.dart';

void main() {
  testWidgets('showAppToast merender Soft Bulat 3A di light & dark mode',
      (tester) async {
    for (final brightness in [Brightness.light, Brightness.dark]) {
      await tester.pumpWidget(MaterialApp(
        theme: buildAnyostoreTheme(brightness: brightness),
        home: Scaffold(
          body: Builder(
            builder: (context) => Center(
              child: FilledButton(
                onPressed: () => showAppToast(
                  context,
                  'Perubahan berhasil disimpan.',
                  title: 'Berhasil',
                  kind: AppToastKind.success,
                ),
                child: const Text('Tampilkan Toast'),
              ),
            ),
          ),
        ),
      ));

      await tester.tap(find.text('Tampilkan Toast'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 250));

      expect(find.text('Berhasil'), findsOneWidget);
      expect(find.text('Perubahan berhasil disimpan.'), findsOneWidget);
      expect(find.byIcon(Icons.check_rounded), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('AppField hairline dan AppHairlineFormGroup tampil rapi',
      (tester) async {
    final nameCtrl = TextEditingController(text: 'Budi');
    final phoneCtrl = TextEditingController();
    addTearDown(nameCtrl.dispose);
    addTearDown(phoneCtrl.dispose);

    await tester.pumpWidget(MaterialApp(
      theme: buildAnyostoreTheme(),
      home: Scaffold(
        body: Padding(
          padding: const EdgeInsets.all(16),
          child: AppHairlineFormGroup(
            children: [
              AppField(
                controller: nameCtrl,
                label: 'Nama Pelanggan',
                hairline: true,
              ),
              AppField(
                controller: phoneCtrl,
                label: 'No. HP',
                hint: '0812...',
                hairline: true,
              ),
            ],
          ),
        ),
      ),
    ));

    expect(find.text('NAMA PELANGGAN'), findsOneWidget);
    expect(find.text('NO. HP'), findsOneWidget);
    expect(find.text('Budi'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('AppEyebrow, AppHeaderCapsule, Refresh, dan BranchAvatar rapi',
      (tester) async {
    var refreshed = false;
    var branchTapped = false;

    await tester.pumpWidget(MaterialApp(
      theme: buildAnyostoreTheme(),
      home: Scaffold(
        body: Column(
          children: [
            const AppEyebrow('Rincian Periode'),
            AppHeaderCapsule(
              children: [
                AppHeaderRefreshButton(
                  onPressed: () => refreshed = true,
                ),
                AppHeaderBranchAvatar(
                  label: 'BASIK PGMTA',
                  onTap: () => branchTapped = true,
                ),
              ],
            ),
          ],
        ),
      ),
    ));

    expect(find.text('RINCIAN PERIODE'), findsOneWidget);
    expect(find.text('B'), findsOneWidget);

    await tester.tap(find.byTooltip('Muat ulang'));
    await tester.tap(find.byTooltip('Pilih toko/gudang'));
    await tester.pump();

    expect(refreshed, isTrue);
    expect(branchTapped, isTrue);
    expect(tester.takeException(), isNull);
  });

  test('tema tombol & snackbar seragam radius 12/16', () {
    final light = buildAnyostoreTheme();
    final filledShape =
        light.filledButtonTheme.style!.shape!.resolve({}) as RoundedRectangleBorder;
    final outlinedShape = light.outlinedButtonTheme.style!.shape!.resolve({})
        as RoundedRectangleBorder;
    expect(filledShape.borderRadius, BorderRadius.circular(12));
    expect(outlinedShape.borderRadius, BorderRadius.circular(12));
    expect(light.filledButtonTheme.style!.minimumSize!.resolve({})!.height, 48);
    expect(
        light.outlinedButtonTheme.style!.minimumSize!.resolve({})!.height, 48);
    final snackShape = light.snackBarTheme.shape as RoundedRectangleBorder;
    expect(snackShape.borderRadius, BorderRadius.circular(16));
  });
}
