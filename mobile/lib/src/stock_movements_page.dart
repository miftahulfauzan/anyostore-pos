// ignore_for_file: prefer_const_constructors

import 'package:flutter/material.dart';

import 'api_client.dart';
import 'app_ui.dart';
import 'format.dart';
import 'task_ui.dart';
import 'ui_kit.dart';

class StockMovementsPage extends StatefulWidget {
  const StockMovementsPage(
      {super.key, required this.api, required this.branchId});
  final ApiClient api;
  final int branchId;

  @override
  State<StockMovementsPage> createState() => _StockMovementsPageState();
}

class _StockMovementsPageState extends State<StockMovementsPage> {
  String _preset = '7d';
  List<Map<String, dynamic>> _rows = [];
  bool _loading = true;
  String? _error;

  (String, String) get _range {
    final now = DateTime.now().toUtc().add(const Duration(hours: 7));
    String d(DateTime x) =>
        '${x.year.toString().padLeft(4, '0')}-${x.month.toString().padLeft(2, '0')}-${x.day.toString().padLeft(2, '0')}';
    return switch (_preset) {
      'today' => (d(now), d(now)),
      '30d' => (d(now.subtract(const Duration(days: 29))), d(now)),
      _ => (d(now.subtract(const Duration(days: 6))), d(now)),
    };
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final (start, end) = _range;
      final rows =
          await widget.api.mutations(limit: 200, dateFrom: start, dateTo: end);
      if (!mounted) return;
      setState(() => _rows = rows.cast<Map<String, dynamic>>());
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _movementTypeLabel(String? type, num qty) {
    final value = (type ?? '').toLowerCase();
    if (value == 'in' ||
        value.contains('masuk') ||
        value.contains('incoming')) {
      return 'Masuk';
    }
    if (value == 'out' ||
        value.contains('keluar') ||
        value.contains('outgoing')) {
      return 'Keluar';
    }
    if (value.contains('adjust') || value.contains('opname')) {
      return 'Penyesuaian';
    }
    if (value.contains('transfer')) return 'Transfer';
    return value.isEmpty ? (qty >= 0 ? 'Masuk' : 'Keluar') : '$type';
  }

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: pageBg(context),
      child: Stack(
        children: [
          const Positioned.fill(child: SoftBlobs()),
          Column(
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: PillTabs(
                  tabs: const [
                    (value: 'today', icon: Icons.today, label: 'Hari ini'),
                    (value: '7d', icon: Icons.date_range, label: '7 hari'),
                    (
                      value: '30d',
                      icon: Icons.calendar_month,
                      label: '30 hari'
                    ),
                  ],
                  selected: _preset,
                  onChanged: (v) {
                    setState(() => _preset = v);
                    _load();
                  },
                ),
              ),
              Expanded(
                child: _loading
                    ? const UiLoadingState(label: 'Memuat riwayat…')
                    : _error != null
                        ? UiErrorState(message: _error!, onRetry: _load)
                        : _rows.isEmpty
                            ? const UiEmptyState(
                                title: 'Belum ada riwayat mutasi',
                                message:
                                    'Perubahan stok pada periode ini akan tampil di sini.',
                                icon: Icons.history)
                            : RefreshIndicator(
                                onRefresh: _load,
                                child: ListView.builder(
                                  physics:
                                      const AlwaysScrollableScrollPhysics(),
                                  padding:
                                      const EdgeInsets.fromLTRB(12, 10, 12, 16),
                                  itemCount: _rows.length + 1,
                                  itemBuilder: (_, index) {
                                    if (index == 0) {
                                      return AppEyebrow(
                                        'Pergerakan Stok · ${_rows.length} mutasi',
                                        padding: const EdgeInsets.fromLTRB(
                                            2, 2, 2, 8),
                                      );
                                    }
                                    final r = _rows[index - 1];
                                    final qty = asNum(r['qty']);
                                    final positive = qty >= 0;
                                    final typeLabel = _movementTypeLabel(
                                        r['type']?.toString(), qty);
                                    final dark = Theme.of(context).brightness ==
                                        Brightness.dark;
                                    final fg = positive
                                        ? (dark
                                            ? const Color(0xFF86EFAC)
                                            : const Color(0xFF137A43))
                                        : (dark
                                            ? const Color(0xFFFDA4AF)
                                            : const Color(0xFFBE123C));
                                    final bg = positive
                                        ? (dark
                                            ? const Color(0x2E86EFAC)
                                            : const Color(0xFFDCFCE7))
                                        : (dark
                                            ? const Color(0x2EFDA4AF)
                                            : const Color(0xFFFFE4E6));
                                    return AppListCard(
                                      child: Row(
                                        children: [
                                          Container(
                                            width: 40,
                                            height: 40,
                                            decoration: BoxDecoration(
                                              color: bg,
                                              borderRadius:
                                                  BorderRadius.circular(11),
                                            ),
                                            child: Icon(
                                                positive
                                                    ? Icons.south_west_rounded
                                                    : Icons.north_east_rounded,
                                                size: 18,
                                                color: fg),
                                          ),
                                          const SizedBox(width: 10),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.start,
                                              children: [
                                                Row(
                                                  children: [
                                                    Expanded(
                                                      child: Text(
                                                          r['product_name']
                                                                  ?.toString() ??
                                                              '',
                                                          maxLines: 1,
                                                          overflow: TextOverflow
                                                              .ellipsis,
                                                          style: TextStyle(
                                                              fontSize: 13,
                                                              fontWeight:
                                                                  FontWeight
                                                                      .w800,
                                                              color: ink(
                                                                  context))),
                                                    ),
                                                    const SizedBox(width: 6),
                                                    AppStatusPill(
                                                      label: typeLabel
                                                          .toUpperCase(),
                                                      fg: fg,
                                                      bg: bg,
                                                    ),
                                                  ],
                                                ),
                                                const SizedBox(height: 2),
                                                Text(
                                                    '${r['warehouse_name'] ?? ''} · ${formatWibDateTime(r['created_at'])}',
                                                    maxLines: 1,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: TextStyle(
                                                      fontSize:
                                                          TaskTypography.micro,
                                                      color: taskMuted(context),
                                                    )),
                                              ],
                                            ),
                                          ),
                                          const SizedBox(width: 8),
                                          Text(
                                            '${positive ? '+' : ''}${qty.toStringAsFixed(0)}',
                                            style: TextStyle(
                                              fontSize: 15,
                                              fontWeight: FontWeight.w800,
                                              color: fg,
                                              fontFeatures: const [
                                                FontFeature.tabularFigures()
                                              ],
                                            ),
                                          ),
                                        ],
                                      ),
                                    );
                                  },
                                ),
                              ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
