import 'package:flutter/material.dart';

import 'app_ui.dart';
import 'format.dart';
import 'task_ui.dart';
import 'theme_controller.dart';
import 'ui_kit.dart';

class PaymentSheet extends StatefulWidget {
  const PaymentSheet(
      {super.key,
      required this.grandTotal,
      this.defaultMethod = 'cash',
      this.onPrintPreview});
  final double grandTotal;

  /// Metode pembayaran awal sesuai toko (BASIK: transfer, Blok B: QRIS).
  final String defaultMethod;

  /// Cetak pratinjau struk (kepala invoice + rincian, tanpa pembayaran).
  /// Mengembalikan nama printer yang dipakai, atau null bila dibatalkan.
  /// Null berarti tombol cetak tidak ditampilkan (mis. di test/pratinjau web).
  final Future<String?> Function()? onPrintPreview;

  @override
  State<PaymentSheet> createState() => _PaymentSheetState();
}

class _PaymentSheetState extends State<PaymentSheet> {
  static const methods = ['cash', 'qris', 'transfer', 'debit'];
  static const labels = {
    'cash': 'Tunai',
    'qris': 'QRIS',
    'transfer': 'Transfer',
    'debit': 'Debit',
  };
  static const icons = {
    'cash': Icons.payments_outlined,
    'qris': Icons.qr_code_2,
    'transfer': Icons.account_balance_outlined,
    'debit': Icons.credit_card,
  };

  late final List<String> _selectedMethods = [widget.defaultMethod];

  /// Mode bayar terpisah harus dinyalakan dulu; tanpa itu menekan metode lain
  /// hanya memindahkan metode pembayaran.
  bool _dualPayment = false;
  final _amountCtrl = TextEditingController();
  final _referenceCtrl = TextEditingController();
  final Map<String, TextEditingController> _splitAmounts = {};
  final Map<String, TextEditingController> _splitReferences = {};
  String? _error;
  String? _printStatus;
  bool _printing = false;
  bool _submitted = false;

  @override
  void initState() {
    super.initState();
    _amountCtrl.text = widget.grandTotal.ceil().toString();
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    _referenceCtrl.dispose();
    for (final controller in _splitAmounts.values) {
      controller.dispose();
    }
    for (final controller in _splitReferences.values) {
      controller.dispose();
    }
    super.dispose();
  }

  double _parse(String raw) {
    final digits = raw.replaceAll(RegExp(r'[^0-9]'), '');
    return double.tryParse(digits) ?? 0;
  }

  double get _paid => _parse(_amountCtrl.text);

  double get _splitTotal => _selectedMethods.fold<double>(
        0,
        (total, method) => total + _parse(_splitAmounts[method]?.text ?? ''),
      );

  bool get _splitAmountsValid => _selectedMethods
      .every((method) => _parse(_splitAmounts[method]?.text ?? '') > 0);

  /// Pastikan setiap metode terpilih punya controller nominal sendiri, supaya
  /// nilai yang diketik tidak hilang saat daftar di-rebuild.
  void _ensureSplitControllers() {
    for (final method in _selectedMethods) {
      _splitAmounts.putIfAbsent(method, () => TextEditingController());
      _splitReferences.putIfAbsent(method, () => TextEditingController());
    }
  }

  void _toggleMethod(String method) {
    setState(() {
      if (!_dualPayment) {
        if (_selectedMethods.length == 1 && _selectedMethods.first == method) {
          return;
        }
        for (final existing in _selectedMethods) {
          _splitAmounts.remove(existing)?.dispose();
          _splitReferences.remove(existing)?.dispose();
        }
        _selectedMethods
          ..clear()
          ..add(method);
        _error = null;
        return;
      }
      if (_selectedMethods.contains(method)) {
        _selectedMethods.remove(method);
        _splitAmounts.remove(method)?.dispose();
        _splitReferences.remove(method)?.dispose();
      } else {
        _selectedMethods.add(method);
        _splitAmounts[method] = TextEditingController();
        _splitReferences[method] = TextEditingController();
      }
      _error = null;
    });
  }

  Map<String, dynamic>? _buildPayload() {
    if (_dualPayment && _selectedMethods.length > 1) {
      if (!_splitAmountsValid) {
        setState(() => _error = 'Isi nominal untuk setiap metode pembayaran.');
        return null;
      }
      if ((_splitTotal - widget.grandTotal).abs() > 0.005) {
        setState(() => _error =
            'Jumlah pembayaran harus sama dengan total ${fmtRp(widget.grandTotal)}.');
        return null;
      }
      return {
        'payment_method': 'split',
        'amount_paid': _splitTotal,
        'payments': [
          for (final method in _selectedMethods)
            {
              'payment_method': method,
              'amount': _parse(_splitAmounts[method]!.text),
              if (_splitReferences[method]!.text.trim().isNotEmpty)
                'reference': _splitReferences[method]!.text.trim(),
            },
        ],
      };
    }

    if (_selectedMethods.isEmpty) {
      setState(() => _error = 'Pilih minimal satu metode pembayaran.');
      return null;
    }

    final method = _selectedMethods.first;
    if (method == 'cash' && _paid < widget.grandTotal - 0.005) {
      setState(() => _error = 'Nominal tunai kurang dari total transaksi.');
      return null;
    }
    return {
      'payment_method': method,
      'amount_paid': method == 'cash' ? _paid : widget.grandTotal,
      if (_referenceCtrl.text.trim().isNotEmpty)
        'payment_reference': _referenceCtrl.text.trim(),
    };
  }

  Future<void> _printPreview() async {
    final job = widget.onPrintPreview;
    if (job == null || _printing) return;
    setState(() {
      _printing = true;
      _printStatus = null;
    });
    try {
      final printer = await job();
      if (!mounted) return;
      setState(() {
        _printStatus = printer == null
            ? 'Cetak pratinjau dibatalkan.'
            : 'Pratinjau terkirim ke $printer';
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _printStatus = 'Cetak pratinjau gagal: $error');
    } finally {
      if (mounted) setState(() => _printing = false);
    }
  }

  List<double> _quickCashPresets(double total) {
    final base = total.ceil().toDouble();
    final candidates = <double>{
      ((base / 50000).ceil() * 50000).toDouble(),
      ((base / 100000).ceil() * 100000).toDouble(),
      if (base < 500000) 500000,
      if (base < 1000000) 1000000,
    }.where((v) => v > base).toList()
      ..sort();
    return candidates.take(3).toList();
  }

  @override
  Widget build(BuildContext context) {
    final isSplit = _dualPayment && _selectedMethods.length > 1;
    final selectedMethod =
        _selectedMethods.isEmpty ? null : _selectedMethods.first;
    final change =
        !isSplit && selectedMethod == 'cash' && _paid >= widget.grandTotal
            ? _paid - widget.grandTotal
            : 0.0;

    return SizedBox(
      height: MediaQuery.sizeOf(context).height * .92,
      child: SafeArea(
        child: Padding(
          padding:
              EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
          child: UiTaskBody(
            action: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_error != null) ...[
                  Semantics(
                    liveRegion: true,
                    child: Text(_error!,
                        style: TextStyle(
                            color: Theme.of(context).colorScheme.error)),
                  ),
                  const SizedBox(height: 8),
                ],
                FilledButton(
                  style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(52)),
                  onPressed: () {
                    if (_submitted) return;
                    final payload = _buildPayload();
                    if (payload != null) {
                      _submitted = true;
                      Navigator.pop(context, payload);
                    }
                  },
                  child: const Text('Selesaikan pembayaran'),
                ),
                TextButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Kembali ke keranjang'),
                ),
              ],
            ),
            children: [
              Row(children: [
                IconButton(
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.arrow_back),
                    tooltip: 'Kembali ke keranjang'),
                Expanded(
                    child: Text('Pembayaran',
                        style: Theme.of(context).textTheme.titleMedium)),
                if (widget.onPrintPreview != null)
                  IconButton(
                    key: const ValueKey('payment-print-preview'),
                    onPressed: _printing ? null : _printPreview,
                    tooltip: 'Cetak pratinjau struk',
                    icon: _printing
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2))
                        : const Icon(Icons.print_outlined),
                  ),
              ]),
              if (_printStatus != null) ...[
                const SizedBox(height: 4),
                Text(_printStatus!,
                    style: TextStyle(color: taskMuted(context))),
              ],
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: ThemeController.heroGradient(
                      dark: Theme.of(context).brightness == Brightness.dark,
                    ),
                  ),
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: [
                    BoxShadow(
                      color: ThemeController.heroSolid(
                        dark: Theme.of(context).brightness == Brightness.dark,
                      ).withValues(alpha: 0.24),
                      blurRadius: 20,
                      offset: const Offset(0, 8),
                    ),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'TOTAL TAGIHAN',
                            style: TextStyle(
                              color: Color(0xCCFFFFFF),
                              fontSize: TaskTypography.micro,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.9,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.18),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(
                              color: Colors.white.withValues(alpha: 0.24),
                            ),
                          ),
                          child: Text(
                            isSplit
                                ? 'SPLIT'
                                : (selectedMethod == null
                                    ? '-'
                                    : labels[selectedMethod]!.toUpperCase()),
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.5,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      fmtRp(widget.grandTotal),
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 32,
                        fontWeight: FontWeight.w800,
                        letterSpacing: -0.5,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                    const SizedBox(height: 3),
                    const Text(
                      'Siap diselesaikan',
                      style: TextStyle(
                        color: Color(0xCCFFFFFF),
                        fontSize: TaskTypography.secondary,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: AppEyebrow(
                      _dualPayment
                          ? 'Pilih 2 metode atau lebih'
                          : 'Metode pembayaran',
                      padding: EdgeInsets.zero,
                    ),
                  ),
                  TextButton(
                    key: const ValueKey('payment-dual-toggle'),
                    style: TextButton.styleFrom(
                      visualDensity: VisualDensity.compact,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      minimumSize: const Size(0, 30),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    onPressed: () => setState(() {
                      _dualPayment = !_dualPayment;
                      if (_dualPayment) _ensureSplitControllers();
                      if (!_dualPayment && _selectedMethods.length > 1) {
                        for (final extra in _selectedMethods.skip(1)) {
                          _splitAmounts.remove(extra)?.dispose();
                          _splitReferences.remove(extra)?.dispose();
                        }
                        _selectedMethods.removeRange(
                            1, _selectedMethods.length);
                      }
                      _error = null;
                    }),
                    child: Text(
                        _dualPayment ? 'Terpisah: aktif' : 'Bayar terpisah',
                        style: const TextStyle(
                            fontSize: 11.5, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  for (final method in methods)
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 3),
                        child: Semantics(
                          selected: _selectedMethods.contains(method),
                          button: true,
                          child: InkWell(
                            key: ValueKey('payment-method-$method'),
                            onTap: () => _toggleMethod(method),
                            borderRadius: BorderRadius.circular(12),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                  vertical: 12, horizontal: 2),
                              decoration: BoxDecoration(
                                color: _selectedMethods.contains(method)
                                    ? ThemeController.heroSolid(
                                        dark: Theme.of(context).brightness ==
                                            Brightness.dark,
                                      )
                                    : taskSurface(context),
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: _selectedMethods.contains(method)
                                      ? ThemeController.heroSolid(
                                          dark: Theme.of(context).brightness ==
                                              Brightness.dark,
                                        )
                                      : taskBorder(context),
                                ),
                              ),
                              child: Column(children: [
                                Icon(icons[method],
                                    color: _selectedMethods.contains(method)
                                        ? Colors.white
                                        : taskMuted(context)),
                                const SizedBox(height: 6),
                                FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Text(labels[method]!,
                                      style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w700,
                                          color:
                                              _selectedMethods.contains(method)
                                                  ? Colors.white
                                                  : ink(context))),
                                ),
                              ]),
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 14),
              if (isSplit) ...[
                AppHairlineFormGroup(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                  children: [
                    for (final method in _selectedMethods) ...[
                      AppField(
                        controller: _splitAmounts[method]!,
                        label: '${labels[method]} (Rp)',
                        icon: icons[method],
                        keyboard: TextInputType.number,
                        onChanged: (_) => setState(() {}),
                        hairline: true,
                      ),
                      if (method != 'cash')
                        AppField(
                          controller: _splitReferences[method]!,
                          label: 'Referensi ${labels[method]} (opsional)',
                          icon: Icons.tag_rounded,
                          hairline: true,
                        ),
                    ],
                  ],
                ),
                const SizedBox(height: 10),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                  decoration: BoxDecoration(
                    color: _splitAmountsValid &&
                            (_splitTotal - widget.grandTotal).abs() <= 0.005
                        ? (Theme.of(context).brightness == Brightness.dark
                            ? const Color(0x2E86EFAC)
                            : const Color(0xFFDCFCE7))
                        : (Theme.of(context).brightness == Brightness.dark
                            ? const Color(0x2EFDA4AF)
                            : const Color(0xFFFFE4E6)),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    !_splitAmountsValid
                        ? 'Isi nominal setiap metode.'
                        : (_splitTotal - widget.grandTotal).abs() <= 0.005
                            ? 'Total pas: ${fmtRp(_splitTotal)}'
                            : _splitTotal < widget.grandTotal
                                ? 'Kurang ${fmtRp(widget.grandTotal - _splitTotal)}'
                                : 'Lebih ${fmtRp(_splitTotal - widget.grandTotal)}',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      color: _splitAmountsValid &&
                              (_splitTotal - widget.grandTotal).abs() <= 0.005
                          ? (Theme.of(context).brightness == Brightness.dark
                              ? const Color(0xFF86EFAC)
                              : const Color(0xFF137A43))
                          : (Theme.of(context).brightness == Brightness.dark
                              ? const Color(0xFFFDA4AF)
                              : const Color(0xFFBE123C)),
                    ),
                  ),
                ),
              ] else if (selectedMethod == 'cash') ...[
                AppHairlineFormGroup(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                  children: [
                    AppField(
                      controller: _amountCtrl,
                      label: 'Tunai diterima (Rp)',
                      icon: Icons.payments_outlined,
                      onChanged: (_) => setState(() {}),
                      keyboard: TextInputType.number,
                      hairline: true,
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    ActionChip(
                      label: const Text('Uang pas'),
                      visualDensity: VisualDensity.compact,
                      onPressed: () => setState(() {
                        _amountCtrl.text = widget.grandTotal.ceil().toString();
                        _error = null;
                      }),
                    ),
                    for (final preset in _quickCashPresets(widget.grandTotal))
                      ActionChip(
                        label: Text(fmtRp(preset)),
                        visualDensity: VisualDensity.compact,
                        onPressed: () => setState(() {
                          _amountCtrl.text = preset.toInt().toString();
                          _error = null;
                        }),
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(
                    color: _paid >= widget.grandTotal - 0.005
                        ? (Theme.of(context).brightness == Brightness.dark
                            ? const Color(0x2E86EFAC)
                            : const Color(0xFFDCFCE7))
                        : (Theme.of(context).brightness == Brightness.dark
                            ? const Color(0x2EFDA4AF)
                            : const Color(0xFFFFE4E6)),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        _paid >= widget.grandTotal - 0.005
                            ? 'Kembalian'
                            : 'Kurang',
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          color: _paid >= widget.grandTotal - 0.005
                              ? (Theme.of(context).brightness == Brightness.dark
                                  ? const Color(0xFF86EFAC)
                                  : const Color(0xFF137A43))
                              : (Theme.of(context).brightness == Brightness.dark
                                  ? const Color(0xFFFDA4AF)
                                  : const Color(0xFFBE123C)),
                        ),
                      ),
                      Text(
                        fmtRp(_paid >= widget.grandTotal - 0.005
                            ? change
                            : widget.grandTotal - _paid),
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          fontFeatures: const [FontFeature.tabularFigures()],
                          color: _paid >= widget.grandTotal - 0.005
                              ? (Theme.of(context).brightness == Brightness.dark
                                  ? const Color(0xFF86EFAC)
                                  : const Color(0xFF137A43))
                              : (Theme.of(context).brightness == Brightness.dark
                                  ? const Color(0xFFFDA4AF)
                                  : const Color(0xFFBE123C)),
                        ),
                      ),
                    ],
                  ),
                ),
              ] else ...[
                if (selectedMethod == null)
                  const Text('Pilih minimal satu metode pembayaran.')
                else ...[
                  AppHairlineFormGroup(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                    children: [
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              'Tagihan ${labels[selectedMethod]}',
                              style: TextStyle(
                                fontSize: TaskTypography.secondary,
                                fontWeight: FontWeight.w600,
                                color: taskMuted(context),
                              ),
                            ),
                            Text(
                              fmtRp(widget.grandTotal),
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w800,
                                fontFeatures: const [
                                  FontFeature.tabularFigures()
                                ],
                                color: ink(context),
                              ),
                            ),
                          ],
                        ),
                      ),
                      AppField(
                        controller: _referenceCtrl,
                        label: 'Referensi (opsional)',
                        icon: Icons.tag_rounded,
                        hairline: true,
                      ),
                    ],
                  ),
                ],
              ],
              const SizedBox(height: 12),
            ],
          ),
        ),
      ),
    );
  }
}
