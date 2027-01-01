import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show SystemUiOverlayStyle;

import 'api_client.dart';
import 'app_ui.dart';
import 'app_navigation.dart';
import 'branch_scope.dart';
import 'format.dart';
import 'printer_service.dart';
import 'product_form_page.dart';
import 'stock_status_donut.dart';
import 'task_ui.dart';
import 'theme_controller.dart';
import 'transfer_history_page.dart';
import 'media_helpers.dart';
import 'ui_kit.dart';

export 'media_helpers.dart';

enum InventoryStockLevel { good, low, empty }

InventoryStockLevel inventoryStockLevel(num stock, num minStock) {
  if (stock <= 0) return InventoryStockLevel.empty;
  if (stock <= minStock) return InventoryStockLevel.low;
  return InventoryStockLevel.good;
}

Color inventoryStockColor(InventoryStockLevel level) => switch (level) {
      InventoryStockLevel.good => kTaskStockGood,
      InventoryStockLevel.low => kTaskStockLow,
      InventoryStockLevel.empty => kTaskStockEmpty,
    };

Color inventoryStockInk(BuildContext context, InventoryStockLevel level) =>
    Theme.of(context).brightness != Brightness.dark
        ? inventoryStockColor(level)
        : switch (level) {
            InventoryStockLevel.good => const Color(0xff86EFAC),
            InventoryStockLevel.low => const Color(0xffFDBA74),
            InventoryStockLevel.empty => const Color(0xffFCA5A5),
          };

Color inventoryStockSurface(BuildContext context, InventoryStockLevel level) {
  final color = inventoryStockColor(level);
  return Theme.of(context).brightness == Brightness.dark
      ? color.withValues(alpha: .24)
      : switch (level) {
          InventoryStockLevel.good => kTaskStockGoodSurface,
          InventoryStockLevel.low => kTaskStockLowSurface,
          InventoryStockLevel.empty => kTaskStockEmptySurface,
        };
}

class InventoryPage extends StatefulWidget {
  const InventoryPage(
      {super.key,
      required this.api,
      required this.branchId,
      this.role,
      this.initialSection = 'stok'});
  final ApiClient api;
  final int branchId;
  final String? role;
  final String initialSection;

  bool get isOwner => role == 'owner';
  bool get canManageMutations => canManageStockMutations(role);

  @override
  State<InventoryPage> createState() => _InventoryPageState();
}

class _InventoryPageState extends State<InventoryPage> {
  @override
  void initState() {
    super.initState();
    if (widget.isOwner) BranchScope.active.addListener(_onBranchScopeChanged);
  }

  int get _activeBranchId => widget.isOwner
      ? BranchScope.active.value ?? widget.branchId
      : widget.branchId;

  void _onBranchScopeChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    if (widget.isOwner) {
      BranchScope.active.removeListener(_onBranchScopeChanged);
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.initialSection == 'incoming' ||
        widget.initialSection == 'outgoing') {
      if (!widget.canManageMutations) {
        return ColoredBox(
          color: pageBg(context),
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.lock_outline, size: 42, color: taskMuted(context)),
                  const SizedBox(height: 12),
                  Text('Akses mutasi stok dibatasi',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                          color: ink(context),
                          fontSize: TaskTypography.sectionTitle,
                          fontWeight: FontWeight.w800)),
                  const SizedBox(height: 6),
                  Text(
                      'Hanya owner dan admin gudang yang dapat mencatat stok masuk atau stok keluar.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: taskMuted(context))),
                ],
              ),
            ),
          ),
        );
      }
      return _InOutForm(
        api: widget.api,
        branchId: _activeBranchId,
        kind: widget.initialSection,
      );
    }
    // Seksi dirender langsung dari initialSection — tanpa selector PillTabs.
    // Mutasi tetap dijaga role (paritas perilaku lama).
    final section =
        widget.initialSection == 'mutasi' && !widget.canManageMutations
            ? 'stok'
            : widget.initialSection;
    Widget body = switch (section) {
      'mutasi' => _MutasiSection(
          key: ValueKey(_activeBranchId),
          api: widget.api,
          branchId: _activeBranchId),
      'transfer' => _TransferSection(
          key: ValueKey(_activeBranchId),
          api: widget.api,
          branchId: _activeBranchId,
          isOwner: widget.isOwner),
      'opname' => _OpnameSection(
          key: ValueKey(_activeBranchId),
          api: widget.api,
          branchId: _activeBranchId),
      'barcode' => _BarcodeSection(api: widget.api),
      _ => _StockSection(
          key: ValueKey(_activeBranchId),
          api: widget.api,
          branchId: _activeBranchId,
          isOwner: widget.isOwner,
          canViewAllWarehouses: widget.role == 'gudang',
          role: widget.role),
    };
    return ColoredBox(
      color: pageBg(context),
      child: Stack(
        children: [
          const Positioned.fill(child: SoftBlobs()),
          Column(
            children: [
              Expanded(child: body),
            ],
          ),
        ],
      ),
    );
  }
}

class _StockSection extends StatefulWidget {
  const _StockSection(
      {super.key,
      required this.api,
      required this.branchId,
      this.isOwner = false,
      this.canViewAllWarehouses = false,
      this.role});
  final ApiClient api;
  final int branchId;
  final bool isOwner;
  final bool canViewAllWarehouses;
  final String? role;

  @override
  State<_StockSection> createState() => _StockSectionState();
}

class _StockSectionState extends State<_StockSection> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode();
  bool _searchFocused = false;

  /// Lebar minimum kolom cari (ikon + teks) yang dijaga di layar sempit —
  /// grup chip menyesuaikan sisanya via FittedBox.
  static const double _searchMinWidth = 72;

  /// Gap 6 + tombol sort 40 di ujung kanan baris kontrol.
  static const double _sortBlockWidth = 46;

  String _branchMode = 'this'; // this | all
  List<Map<String, dynamic>> _branches = [];
  List<Map<String, dynamic>> _warehouses = [];
  String _warehouseId = '';
  int? _branchId;
  List<Map<String, dynamic>> _rows = [];
  Map<String, dynamic> _summary = {};
  bool _loading = true;
  String? _error;
  _StockFilter _filter = _StockFilter.semua;
  String _sort = 'nama'; // nama | nama_desc | stok_asc | stok_desc

  int get _activeBranchId => _branchId ?? widget.branchId;

  int get _totalProducts => asNum(_summary['total_products']).toInt();
  int get _totalStock => asNum(_summary['total_stock']).toInt();

  // Hitungan status diturunkan dari baris yang benar-benar ditampilkan,
  // bukan dari summary backend: `low_stock` backend memakai
  // total_stock <= min_stock (termasuk produk habis) sehingga tidak cocok
  // dengan filter "Menipis" di daftar (0 < stok <= min).
  int get _lowStock => _rows
      .where((row) =>
          inventoryStockLevel(
              asNum(row['total_stock']), asNum(row['min_stock'])) ==
          InventoryStockLevel.low)
      .length;
  int get _outOfStock => _rows
      .where((row) =>
          inventoryStockLevel(
              asNum(row['total_stock']), asNum(row['min_stock'])) ==
          InventoryStockLevel.empty)
      .length;
  int get _goodStock => _rows.length - _lowStock - _outOfStock;

  bool get _searchExpanded => _searchFocused || _search.text.trim().isNotEmpty;

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  String get _selectedWarehouseName {
    // Mode "Semua" (owner: semua toko/gudang, gudang: semua gudang) harus
    // berlabel jelas — angka hero menunjukkan scope itu.
    if (_branchMode == 'all') {
      return widget.canViewAllWarehouses ? 'Semua gudang' : 'Semua toko/gudang';
    }
    if (_warehouseId.isEmpty && widget.canViewAllWarehouses) {
      return 'Semua gudang';
    }
    for (final warehouse in _warehouses) {
      if ('${warehouse['id']}' == _warehouseId) {
        return _warehouseLabel(warehouse);
      }
    }
    return 'Gudang';
  }

  /// Subteks scope hanya bisa diketuk bila ada pemilih yang tersedia.
  bool get _scopePickable => widget.isOwner || _warehouses.isNotEmpty;

  String _warehouseLabel(Map<String, dynamic> warehouse) {
    final name = warehouse['name']?.toString() ?? 'Gudang';
    final branch = warehouse['branch_name']?.toString();
    return branch == null || branch.isEmpty ? name : '$branch · $name';
  }

  Widget _searchField() {
    // Pill 40px digambar sendiri (pola sama dengan _FilterChip dan
    // _SortMenuButton) supaya tinggi & warna persis senada — TextField-nya
    // transparan di dalam. Teks memakai tinggi natural sehingga Row yang
    // menengahkan secara vertikal (decoration collapsed tidak menegangkan
    // teks ke tinggi kotak). Background tetap natural saat fokus/memanjang;
    // hanya garis yang berubah ke warna primary.
    final dark = Theme.of(context).brightness == Brightness.dark;
    final expanded = _searchExpanded;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      // Ketukan di mana pun pada pill memanggil keyboard.
      onTap: () => _searchFocus.requestFocus(),
      child: Container(
        height: 40,
        decoration: BoxDecoration(
          color: dark ? kTaskDarkSurface : kTaskSurface,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: _searchFocused
                ? Theme.of(context).colorScheme.primary
                : (dark ? kTaskDarkBorder : kTaskBorder),
            width: _searchFocused ? 1.6 : 1,
          ),
        ),
        child: Row(
          children: [
            SizedBox(
              width: 40,
              child: Icon(Icons.search_rounded,
                  size: 18, color: taskMuted(context)),
            ),
            Expanded(
              child: TextField(
                key: const ValueKey('inventory-stock-search-field'),
                controller: _search,
                focusNode: _searchFocus,
                maxLines: 1,
                textInputAction: TextInputAction.search,
                style: TextStyle(
                    fontSize: TaskTypography.label, color: ink(context)),
                textAlignVertical: TextAlignVertical.center,
                decoration: InputDecoration(
                  isCollapsed: true,
                  filled: false,
                  contentPadding: EdgeInsets.zero,
                  hintText: expanded ? 'Cari produk / SKU' : 'Cari',
                  hintStyle: TextStyle(
                      fontSize: 12,
                      color: taskMuted(context).withValues(alpha: .72)),
                  border: InputBorder.none,
                  enabledBorder: InputBorder.none,
                  focusedBorder: InputBorder.none,
                  errorBorder: InputBorder.none,
                  focusedErrorBorder: InputBorder.none,
                  disabledBorder: InputBorder.none,
                ),
                onChanged: (_) => setState(() {}),
                onSubmitted: (_) => _load(),
              ),
            ),
            if (expanded)
              InkWell(
                key: const ValueKey('inventory-search-clear'),
                borderRadius: BorderRadius.circular(999),
                onTap: _clearSearch,
                child: SizedBox(
                  width: 40,
                  height: 40,
                  child: Icon(Icons.close_rounded,
                      size: 18, color: taskMuted(context)),
                ),
              ),
          ],
        ),
      ),
    );
  }

  /// Pemilih gudang bottom sheet — dipanggil dari subteks hero.
  Future<void> _pickWarehouse() async {
    final v = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Text('Pilih Gudang',
                  style: TextStyle(
                      fontSize: TaskTypography.body,
                      fontWeight: FontWeight.w800,
                      color: ink(ctx))),
            ),
            if (widget.canViewAllWarehouses)
              ListTile(
                leading: const Icon(Icons.all_inclusive, size: 18),
                title: const Text('Semua gudang'),
                onTap: () => Navigator.pop(ctx, ''),
              ),
            for (final w in _warehouses)
              ListTile(
                leading: const Icon(Icons.warehouse_outlined, size: 18),
                title: Text(_warehouseLabel(w)),
                onTap: () => Navigator.pop(ctx, '${w['id']}'),
              ),
          ],
        ),
      ),
    );
    if (v == null || !mounted) return;
    setState(() => _warehouseId = v);
    _load();
  }

  /// Pilih toko/gudang yang ingin dilihat lewat bottom sheet.
  Future<void> _pickBranch() async {
    final v = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Text('Pilih Toko/Gudang',
                  style: TextStyle(
                      fontSize: TaskTypography.body,
                      fontWeight: FontWeight.w800,
                      color: ink(ctx))),
            ),
            for (final b in _branches)
              ListTile(
                leading: const Icon(Icons.store, size: 18),
                title: Text(b['name']?.toString() ?? ''),
                onTap: () => Navigator.pop(ctx, 'branch-${b['id']}'),
              ),
            ListTile(
              leading: const Icon(Icons.all_inclusive, size: 18),
              title: const Text('Semua toko/gudang'),
              onTap: () => Navigator.pop(ctx, 'all'),
            ),
          ],
        ),
      ),
    );
    if (v == null || !mounted) return;
    final selectedBranch =
        v == 'all' ? null : int.tryParse(v.replaceFirst('branch-', ''));
    setState(() {
      _branchMode = v;
      _branchId = selectedBranch;
      _warehouseId = '';
    });
    if (selectedBranch != null && BranchScope.active.value != selectedBranch) {
      await BranchScope.set(selectedBranch);
      return;
    }
    await _loadWarehouses();
    if (mounted) _load();
  }

  @override
  void initState() {
    super.initState();
    if (widget.canViewAllWarehouses) _branchMode = 'all';
    if (widget.isOwner) {
      _branchId = BranchScope.active.value ?? widget.branchId;
    }
    // Kolom cari yang fokus memanjang menutupi chip filter & sort.
    _searchFocus.addListener(() {
      if (mounted) setState(() => _searchFocused = _searchFocus.hasFocus);
    });
    _loadBranches();
    _initializeStockScope();
  }

  /// Bersihkan kata kunci lalu kembalikan baris ke keadaan normal.
  void _clearSearch() {
    final hadQuery = _search.text.trim().isNotEmpty;
    _search.clear();
    _searchFocus.unfocus();
    if (hadQuery) _load();
  }

  Future<void> _initializeStockScope() async {
    await _loadWarehouses();
    if (mounted) _load();
  }

  List<Map<String, dynamic>> get _sorted {
    final rows = List<Map<String, dynamic>>.of(_rows);
    switch (_sort) {
      case 'nama_desc':
        rows.sort((a, b) => (b['name'] ?? '')
            .toString()
            .toLowerCase()
            .compareTo((a['name'] ?? '').toString().toLowerCase()));
        break;
      case 'stok_asc':
        rows.sort((a, b) =>
            asNum(a['total_stock']).compareTo(asNum(b['total_stock'])));
        break;
      case 'stok_desc':
        rows.sort((a, b) =>
            asNum(b['total_stock']).compareTo(asNum(a['total_stock'])));
        break;
      default:
        rows.sort((a, b) => (a['name'] ?? '')
            .toString()
            .toLowerCase()
            .compareTo((b['name'] ?? '').toString().toLowerCase()));
    }
    return rows;
  }

  Future<void> _loadBranches() async {
    if (!widget.isOwner) return;
    try {
      final rows = await widget.api.branches();
      if (!mounted) return;
      setState(() {
        _branches = rows.cast<Map<String, dynamic>>();
        _branchId ??= widget.branchId;
      });
    } catch (_) {}
  }

  Future<void> _loadWarehouses() async {
    if (_branchMode == 'all' && !widget.canViewAllWarehouses) {
      if (mounted) {
        setState(() {
          _warehouses = [];
          _warehouseId = '';
        });
      }
      return;
    }
    try {
      final rows = widget.canViewAllWarehouses
          ? await widget.api.allWarehouses()
          : await widget.api.warehouses(_branchId ?? widget.branchId);
      if (!mounted) return;
      final warehouses = rows.cast<Map<String, dynamic>>();
      setState(() {
        _warehouses = warehouses;
        if (!widget.canViewAllWarehouses &&
            !warehouses.any((row) => '${row['id']}' == _warehouseId)) {
          _warehouseId = warehouses.isEmpty ? '' : '${warehouses.first['id']}';
        }
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.api.stockTotal(
          branchId: _branchId ?? widget.branchId,
          search: _search.text.trim(),
          allBranches: _branchMode == 'all',
          warehouseId: int.tryParse(_warehouseId));
      var rows =
          ((data['products'] as List?) ?? []).cast<Map<String, dynamic>>();

      // Older backend releases did not include photo_path in stock-total.
      // Enrich the same product rows from the catalog so the mobile stock
      // screen does not lose photos while the server is being rolled out.
      if (_branchMode != 'all' &&
          rows.any((row) => stockProductPhotoPath(row).isEmpty)) {
        try {
          final catalog = await widget.api.products(
            branchId: _branchId ?? widget.branchId,
            search: _search.text.trim(),
          );
          final byId = <String, Map<String, dynamic>>{};
          final byName = <String, Map<String, dynamic>>{};
          for (final item in catalog) {
            if (item is! Map) continue;
            final product = item.cast<String, dynamic>();
            final photo = stockProductPhotoPath(product);
            if (photo.isEmpty) continue;
            final id = product['id']?.toString();
            if (id != null && id.isNotEmpty) byId[id] = product;
            final name = product['name']?.toString().trim().toLowerCase();
            if (name != null && name.isNotEmpty) byName[name] = product;
          }
          final enrichedRows = <Map<String, dynamic>>[];
          for (final row in rows) {
            if (stockProductPhotoPath(row).isNotEmpty) {
              enrichedRows.add(row);
              continue;
            }
            final rowId =
                row['id']?.toString() ?? row['product_id']?.toString() ?? '';
            final rowName = row['name']?.toString().trim().toLowerCase() ?? '';
            final match = byId[rowId] ?? byName[rowName];
            enrichedRows.add(match == null
                ? row
                : {...row, 'photo_path': stockProductPhotoPath(match)});
          }
          rows = enrichedRows;
        } catch (_) {
          // The stock data remains usable if the compatibility lookup fails.
        }
      }
      if (!mounted) return;
      setState(() {
        _summary = (data['summary'] as Map<String, dynamic>?) ?? {};
        _rows = rows;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openProductEditor(Map<String, dynamic> row) async {
    final id = int.tryParse('${row['id'] ?? row['product_id']}');
    if (id == null) return;
    final productBranchId =
        int.tryParse('${row['branch_id']}') ?? _branchId ?? widget.branchId;
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => ProductFormPage(
        api: widget.api,
        branchId: productBranchId,
        existing: {...row, 'id': id},
      ),
    ));
    if (mounted) _load();
  }

  List<Map<String, dynamic>> get _visibleRows {
    final rows = _sorted;
    switch (_filter) {
      case _StockFilter.menipis:
        return rows
            .where((row) =>
                inventoryStockLevel(
                    asNum(row['total_stock']), asNum(row['min_stock'])) ==
                InventoryStockLevel.low)
            .toList();
      case _StockFilter.habis:
        return rows
            .where((row) =>
                inventoryStockLevel(
                    asNum(row['total_stock']), asNum(row['min_stock'])) ==
                InventoryStockLevel.empty)
            .toList();
      case _StockFilter.semua:
        return rows;
    }
  }

  Future<void> _openTool(String tool) async {
    switch (tool) {
      case 'mutasi':
        await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => Scaffold(
                  backgroundColor: pageBg(context),
                  appBar: AppBar(title: const Text('Mutasi Stok')),
                  body: _MutasiSection(
                      api: widget.api, branchId: _activeBranchId),
                )));
        break;
      case 'barcode':
        await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => Scaffold(
                  backgroundColor: pageBg(context),
                  appBar: AppBar(title: const Text('Cetak Barcode')),
                  body: _BarcodeSection(api: widget.api),
                )));
        break;
      case 'transfer':
        await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => Scaffold(
                  backgroundColor: pageBg(context),
                  appBar: AppBar(title: const Text('Transfer stok')),
                  body: _TransferSection(
                      api: widget.api,
                      branchId: _activeBranchId,
                      isOwner: widget.isOwner),
                )));
        break;
      case 'opname':
        await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => Scaffold(
                  backgroundColor: pageBg(context),
                  appBar: AppBar(title: const Text('Opname')),
                  body: _OpnameSection(
                      api: widget.api, branchId: _activeBranchId),
                )));
        break;
      case 'transfer-history':
        await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) =>
                TransferHistoryPage(api: widget.api, role: widget.role)));
        break;
      case 'incoming':
      case 'outgoing':
        await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => InventoryPage(
                  api: widget.api,
                  branchId: _activeBranchId,
                  role: widget.role,
                  initialSection: tool,
                )));
        break;
      default:
        return;
    }
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          key: const ValueKey('inventory-stock-controls'),
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
          child: _StockSummaryHero(
            totalStock: _totalStock,
            totalProducts: _totalProducts,
            lowStock: _lowStock,
            outOfStock: _outOfStock,
            goodStock: _goodStock,
            scopeLabel: _selectedWarehouseName,
            scopePickable: _scopePickable,
            role: widget.role,
            canManage: canManageStockMutations(widget.role),
            onPickScope: () {
              if (widget.isOwner) {
                _pickBranch();
              } else if (_warehouses.isNotEmpty) {
                _pickWarehouse();
              }
            },
            onOpenTool: _openTool,
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
          // Satu baris seragam 40px: chip filter + kolom cari + sort (urutan
          // mockup). Chip & sort mengambil lebar natural — bukan share flex —
          // supaya ukurannya tidak disusutkan dan kolom cari tidak melar
          // berlebihan. Saat kolom cari fokus, chip & sort menyusut tertutup
          // lewat AnimatedSize dan kolom cari memanjang penuh (hanya lebar
          // yang bergerak — warna field tetap natural). Di layar sempit grup
          // chip menyusut proporsional via FittedBox dengan batas sisa lebar
          // minimum kolom cari, jadi baris tetap satu tanpa overflow.
          child: LayoutBuilder(builder: (context, constraints) {
            final chipsMax = math.max(
                0.0, constraints.maxWidth - _searchMinWidth - _sortBlockWidth);
            return Row(
              children: [
                AnimatedSize(
                  duration: const Duration(milliseconds: 200),
                  curve: Curves.easeOutCubic,
                  alignment: Alignment.centerLeft,
                  child: _searchExpanded
                      ? const SizedBox(width: 0, height: 40)
                      : ConstrainedBox(
                          constraints: BoxConstraints(maxWidth: chipsMax),
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: Alignment.centerLeft,
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                _FilterChip(
                                    label: 'Semua',
                                    active: _filter == _StockFilter.semua,
                                    onTap: () => setState(
                                        () => _filter = _StockFilter.semua)),
                                const SizedBox(width: 6),
                                _FilterChip(
                                    label: 'Menipis',
                                    active: _filter == _StockFilter.menipis,
                                    onTap: () => setState(
                                        () => _filter = _StockFilter.menipis)),
                                const SizedBox(width: 6),
                                _FilterChip(
                                    label: 'Habis',
                                    active: _filter == _StockFilter.habis,
                                    onTap: () => setState(
                                        () => _filter = _StockFilter.habis)),
                              ],
                            ),
                          ),
                        ),
                ),
                const SizedBox(width: 6),
                Expanded(child: _searchField()),
                const SizedBox(width: 6),
                AnimatedSize(
                  duration: const Duration(milliseconds: 200),
                  curve: Curves.easeOutCubic,
                  alignment: Alignment.centerRight,
                  child: _searchExpanded
                      ? const SizedBox(width: 0, height: 40)
                      : _SortMenuButton(
                          sort: _sort,
                          onChanged: (v) => setState(() => _sort = v),
                        ),
                ),
              ],
            );
          }),
        ),
        Expanded(
          child: _loading
              ? const UiLoadingState(label: 'Memuat stok…')
              : _error != null
                  ? UiErrorState(message: _error!, onRetry: _load)
                  : _visibleRows.isEmpty
                      ? AppEmptyState(
                          icon: Icons.inventory_2_outlined,
                          title: 'Belum ada produk',
                          message: _filter == _StockFilter.semua
                              ? 'Coba ganti gudang atau kata pencarian.'
                              : 'Tidak ada produk dengan filter ini.')
                      : _buildFlatList(),
        ),
      ],
    );
  }

  Widget _buildFlatList() {
    final rows = _visibleRows;
    return GlassCard(
      radius: 12,
      padding: EdgeInsets.zero,
      child: ListView.builder(
        padding: EdgeInsets.fromLTRB(
          0,
          4,
          0,
          16 + MediaQuery.paddingOf(context).bottom,
        ),
        itemCount: rows.length,
        itemBuilder: (_, i) {
          final row = rows[i];
          final stock = asNum(row['total_stock']);
          final minStock = asNum(row['min_stock']);
          final level = inventoryStockLevel(stock, minStock);
          final statusLabel = switch (level) {
            InventoryStockLevel.good => 'AMAN',
            InventoryStockLevel.low => 'MENIPIS',
            InventoryStockLevel.empty => 'HABIS',
          };
          final meta = [
            row['sku']?.toString() ?? '',
            productSecondaryLabel(row),
            row['branch_name']?.toString() ?? '',
          ].where((part) => part.isNotEmpty).join(' · ');
          final child = Row(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 0, 8),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(9),
                  child: SizedBox(
                    width: 42,
                    height: 42,
                    child: UiProductPhoto(
                      path: stockProductPhotoPath(row),
                      baseUrl: widget.api.baseUrl,
                      width: 42,
                      height: 42,
                      fit: BoxFit.cover,
                      label: 'Foto ${productDisplayName(row)}',
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 9),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(productDisplayName(row),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: TaskTypography.label,
                              fontWeight: FontWeight.w700,
                              color: ink(context))),
                      if (meta.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(meta,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                                fontSize: TaskTypography.micro,
                                color: taskMuted(context))),
                      ],
                    ],
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(6, 8, 12, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text('${stock.toInt()}',
                        style: TextStyle(
                            fontSize: TaskTypography.cardTitle,
                            fontWeight: FontWeight.w800,
                            fontFeatures: const [FontFeature.tabularFigures()],
                            color: ink(context))),
                    const SizedBox(height: 2),
                    Text(statusLabel,
                        style: TextStyle(
                            fontSize: TaskTypography.micro,
                            fontWeight: FontWeight.w800,
                            letterSpacing: .04,
                            color: inventoryStockInk(context, level))),
                  ],
                ),
              ),
            ],
          );
          final tile = InkWell(
            onTap: () => _openProductEditor(row),
            child: child,
          );
          if (i == 0) return tile;
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Divider(
                  height: 1,
                  indent: 64,
                  color: Theme.of(context).brightness == Brightness.dark
                      ? kTaskDarkBorder
                      : kTaskBorder),
              tile,
            ],
          );
        },
      ),
    );
  }
}

/// Filter status stok di daftar.
enum _StockFilter { semua, menipis, habis }

/// Hero ringkasan stok: total pcs + donut komposisi status, menyatu dengan
/// warna AppBar denim sehingga terlihat satu blok header.
class _StockSummaryHero extends StatelessWidget {
  const _StockSummaryHero({
    required this.totalStock,
    required this.totalProducts,
    required this.lowStock,
    required this.outOfStock,
    required this.goodStock,
    required this.scopeLabel,
    required this.scopePickable,
    required this.role,
    required this.canManage,
    required this.onPickScope,
    required this.onOpenTool,
  });

  final int totalStock;
  final int totalProducts;
  final int lowStock;
  final int outOfStock;
  final int goodStock;
  final String scopeLabel;
  final bool scopePickable;
  final String? role;
  final bool canManage;
  final VoidCallback onPickScope;
  final ValueChanged<String> onOpenTool;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final heroColors = ThemeController.heroGradient(dark: dark);
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(12),
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomRight,
          colors: heroColors,
        ),
      ),
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Stack(
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Padding(
                      // Ruang kebab di kanan atas.
                      padding: const EdgeInsets.only(right: 40),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('TOTAL STOK',
                              style: TextStyle(
                                  fontSize: TaskTypography.micro,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: .12,
                                  color: Colors.white.withValues(alpha: .7))),
                          const SizedBox(height: 2),
                          FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: Alignment.centerLeft,
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.baseline,
                              textBaseline: TextBaseline.alphabetic,
                              children: [
                                Text(fmtNum(totalStock),
                                    style: const TextStyle(
                                        fontSize: TaskTypography.displayCompact,
                                        fontWeight: FontWeight.w800,
                                        letterSpacing: -.02,
                                        color: Colors.white)),
                                const SizedBox(width: 4),
                                Text('pcs',
                                    style: TextStyle(
                                        fontSize: TaskTypography.micro,
                                        fontWeight: FontWeight.w700,
                                        color: Colors.white
                                            .withValues(alpha: .7))),
                              ],
                            ),
                          ),
                          const SizedBox(height: 6),
                          if (scopePickable)
                            Material(
                              color: Colors.transparent,
                              child: InkWell(
                                borderRadius: BorderRadius.circular(8),
                                onTap: onPickScope,
                                child: Tooltip(
                                  message: 'Pilih gudang',
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                        vertical: 2, horizontal: 2),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Flexible(
                                          child: Text(
                                            '${fmtNum(totalProducts)} produk · $scopeLabel',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                                fontSize:
                                                    TaskTypography.secondary,
                                                fontWeight: FontWeight.w600,
                                                color: Colors.white
                                                    .withValues(alpha: .66)),
                                          ),
                                        ),
                                        Icon(Icons.expand_more,
                                            size: 15,
                                            color: Colors.white
                                                .withValues(alpha: .6)),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                            )
                          else
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 2),
                              child: Text(
                                '${fmtNum(totalProducts)} produk · $scopeLabel',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                    fontSize: TaskTypography.secondary,
                                    fontWeight: FontWeight.w600,
                                    color: Colors.white.withValues(alpha: .66)),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 84,
                    height: 84,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        StockStatusDonut(
                            good: goodStock, low: lowStock, empty: outOfStock),
                        Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(fmtNum(totalProducts),
                                style: const TextStyle(
                                    fontSize: TaskTypography.label,
                                    fontWeight: FontWeight.w800,
                                    color: Colors.white)),
                            Text('PRODUK',
                                style: TextStyle(
                                    fontSize: TaskTypography.micro,
                                    fontWeight: FontWeight.w700,
                                    letterSpacing: .06,
                                    color: Colors.white.withValues(alpha: .6))),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              Positioned(
                top: 0,
                right: 0,
                child: _HeroToolMenu(
                    role: role, canManage: canManage, onOpenTool: onOpenTool),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 12,
            runSpacing: 4,
            children: [
              _HeroLegendDot(
                  color: StockStatusDonut.goodColor, label: 'Aman $goodStock'),
              _HeroLegendDot(
                  color: StockStatusDonut.lowColor, label: 'Menipis $lowStock'),
              _HeroLegendDot(
                  color: StockStatusDonut.emptyColor,
                  label: 'Habis $outOfStock'),
            ],
          ),
        ],
      ),
    );
  }
}

class _HeroLegendDot extends StatelessWidget {
  const _HeroLegendDot({required this.color, required this.label});
  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(shape: BoxShape.circle, color: color)),
        const SizedBox(width: 5),
        Text(label,
            style: TextStyle(
                fontSize: TaskTypography.micro,
                fontWeight: FontWeight.w600,
                color: Colors.white.withValues(alpha: .8))),
      ],
    );
  }
}

/// Menu ⋮ di hero: pintu ke Mutasi, Cetak Barcode, dan Riwayat Transfer.
class _HeroToolMenu extends StatelessWidget {
  const _HeroToolMenu({
    required this.role,
    required this.canManage,
    required this.onOpenTool,
  });

  final String? role;
  final bool canManage;
  final ValueChanged<String> onOpenTool;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final iconColor = dark ? kTaskDarkInk : kTaskDark;
    return PopupMenuButton<String>(
      tooltip: 'Opsi inventori',
      color: appDropdownColor(context),
      offset: const Offset(0, 8),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      onSelected: onOpenTool,
      itemBuilder: (context) => [
        if (canManage)
          PopupMenuItem<String>(
              value: 'mutasi',
              child: Row(children: [
                Icon(Icons.swap_vert, size: 18, color: iconColor),
                const SizedBox(width: 10),
                const Text('Mutasi'),
              ])),
        PopupMenuItem<String>(
            value: 'barcode',
            child: Row(children: [
              Icon(Icons.qr_code_scanner, size: 18, color: iconColor),
              const SizedBox(width: 10),
              const Text('Cetak Barcode'),
            ])),
        if (role != 'kasir')
          PopupMenuItem<String>(
              value: 'transfer-history',
              child: Row(children: [
                Icon(Icons.history, size: 18, color: iconColor),
                const SizedBox(width: 10),
                const Text('Riwayat Transfer'),
              ])),
      ],
      child: Padding(
        padding: const EdgeInsets.all(6),
        child: Icon(Icons.more_vert,
            size: 20, color: Colors.white.withValues(alpha: .8)),
      ),
    );
  }
}

/// Chip pill filter status: aktif denim solid, nonaktif permukaan netral.
/// Tinggi tetap 40px supaya setara dengan kolom cari & tombol sort dalam
/// satu baris.
class _FilterChip extends StatelessWidget {
  const _FilterChip({
    required this.label,
    required this.active,
    required this.onTap,
  });

  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Material(
      color: active ? kTaskDark : (dark ? kTaskDarkSurface : kTaskSurface),
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
          height: 40,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
                color: active
                    ? kTaskDark
                    : (dark ? kTaskDarkBorder : kTaskBorder)),
          ),
          child: Text(label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                  fontSize: TaskTypography.secondary,
                  fontWeight: FontWeight.w700,
                  color: active ? Colors.white : ink(context))),
        ),
      ),
    );
  }
}

class _MutasiSection extends StatefulWidget {
  const _MutasiSection({super.key, required this.api, required this.branchId});
  final ApiClient api;
  final int branchId;

  @override
  State<_MutasiSection> createState() => _MutasiSectionState();
}

class _MutasiSectionState extends State<_MutasiSection> {
  List<Map<String, dynamic>> _rows = [];
  String _filter = '';
  bool _loading = true;
  String? _error;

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
      final rows = await widget.api.mutations(
          type: _filter.isEmpty ? null : _filter,
          dateFrom: todayWib(),
          dateTo: todayWib());
      if (!mounted) return;
      setState(() => _rows = rows.cast<Map<String, dynamic>>());
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openForm(String kind) async {
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) =>
          _InOutForm(api: widget.api, branchId: widget.branchId, kind: kind),
    ));
    if (!mounted) return;
    _load();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(children: [
              Expanded(
                  child: FilledButton.icon(
                onPressed: () => _openForm('incoming'),
                style: FilledButton.styleFrom(
                    backgroundColor: kTaskTeal,
                    foregroundColor: Colors.white,
                    minimumSize: const Size(0, 64)),
                icon: const Icon(Icons.move_to_inbox_outlined),
                label: const Text('Stok masuk'),
              )),
              const SizedBox(width: 12),
              Expanded(
                  child: FilledButton.icon(
                onPressed: () => _openForm('outgoing'),
                style: FilledButton.styleFrom(
                    backgroundColor: kTaskTerracotta,
                    foregroundColor: Colors.white,
                    minimumSize: const Size(0, 64)),
                icon: const Icon(Icons.outbox_outlined),
                label: const Text('Stok keluar'),
              )),
            ])),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
          child: AppSelectField<String>(
            value: _filter,
            decoration: appFieldDecoration(context, label: 'Jenis mutasi'),
            items: const [
              DropdownMenuItem(value: '', child: Text('Semua')),
              DropdownMenuItem(
                  value: 'purchase', child: Text('Pembelian masuk')),
              DropdownMenuItem(value: 'adjustment', child: Text('Penyesuaian')),
              DropdownMenuItem(value: 'sale', child: Text('Penjualan')),
              DropdownMenuItem(value: 'sale_return', child: Text('Retur')),
              DropdownMenuItem(value: 'damage', child: Text('Rusak')),
              DropdownMenuItem(value: 'loss', child: Text('Hilang')),
              DropdownMenuItem(value: 'gift', child: Text('Hadiah')),
              DropdownMenuItem(
                  value: 'transfer_in', child: Text('Transfer masuk')),
              DropdownMenuItem(
                  value: 'transfer_out', child: Text('Transfer keluar')),
            ],
            onChanged: (v) {
              setState(() => _filter = v ?? '');
              _load();
            },
          ),
        ),
        Expanded(
          child: _loading
              ? const UiLoadingState(label: 'Memuat mutasi…')
              : _error != null
                  ? UiErrorState(message: _error!, onRetry: _load)
                  : _rows.isEmpty
                      ? const AppEmptyState(
                          icon: Icons.swap_vert,
                          title: 'Belum ada mutasi hari ini',
                          message:
                              'Mutasi yang dicatat hari ini akan tampil di sini.')
                      : ListView.separated(
                          padding: const EdgeInsets.fromLTRB(12, 12, 12, 16),
                          itemCount: _rows.length,
                          separatorBuilder: (_, __) =>
                              const SizedBox(height: 8),
                          itemBuilder: (_, i) {
                            final r = _rows[i];
                            final positive = asNum(r['qty']) >= 0;
                            final accent =
                                positive ? kTaskTeal : kTaskTerracotta;
                            final t = (r['type'] ?? '').toString();
                            final initial = t.isEmpty
                                ? '?'
                                : t.split('_').first.toUpperCase()[0];
                            return AppListCard(
                              onTap: null,
                              child: Row(
                                children: [
                                  Container(
                                    width: 40,
                                    height: 40,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: accent.withValues(alpha: .12),
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: Text(initial,
                                        style: TextStyle(
                                            fontSize: TaskTypography.label,
                                            fontWeight: FontWeight.w800,
                                            color: accent)),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                            r['product_name']?.toString() ?? '',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                                fontSize:
                                                    TaskTypography.secondary,
                                                fontWeight: FontWeight.w800,
                                                color: ink(context))),
                                        const SizedBox(height: 1),
                                        Text(
                                            '${r['type'] ?? ''} · ${r['warehouse_name'] ?? ''} · ${r['created_at'] ?? ''}',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                                fontSize: TaskTypography.micro,
                                                color: taskMuted(context))),
                                      ],
                                    ),
                                  ),
                                  Text('${positive ? '+' : ''}${r['qty']}',
                                      style: TextStyle(
                                          fontSize: TaskTypography.secondary,
                                          fontWeight: FontWeight.w800,
                                          fontFeatures: const [
                                            FontFeature.tabularFigures()
                                          ],
                                          color: accent)),
                                ],
                              ),
                            );
                          },
                        ),
        ),
      ],
    );
  }
}

class _InOutForm extends StatefulWidget {
  const _InOutForm(
      {required this.api, required this.branchId, required this.kind});
  final ApiClient api;
  final int branchId;
  final String kind; // incoming | outgoing

  @override
  State<_InOutForm> createState() => _InOutFormState();
}

/// Warna pembeda: hijau untuk Stok Masuk, oranye untuk Stok Keluar.
Color _inOutAccent(String kind) =>
    kind == 'incoming' ? kTaskTeal : kTaskTerracotta;

String _inOutLabel(String kind) =>
    kind == 'incoming' ? 'Stok Masuk' : 'Stok Keluar';

class _InOutFormState extends State<_InOutForm> {
  List<Map<String, dynamic>> _warehouses = [];
  List<Map<String, dynamic>> _channels = [];
  List<Map<String, dynamic>> _catalog = [];
  String _warehouseId = '';
  String _channel = 'toko';
  String _transactionDate = todayWib();
  String _batch = '';
  String _notes = '';
  String _catalogQuery = '';
  final List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  bool _catalogLoading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final warehouses = (await widget.api.warehouses(widget.branchId))
          .cast<Map<String, dynamic>>();
      final warehouseId = warehouses.isEmpty ? '' : '${warehouses.first['id']}';
      final results = await Future.wait([
        widget.api.incomingProducts(
            branchId: widget.branchId, warehouseId: int.tryParse(warehouseId)),
        if (widget.kind == 'outgoing') widget.api.channels(),
      ]);
      if (!mounted) return;
      setState(() {
        _warehouses = warehouses;
        _catalog = results[0].cast<Map<String, dynamic>>();
        if (widget.kind == 'outgoing') {
          _channels = results[1].cast<Map<String, dynamic>>();
          if (!_channels
              .any((channel) => channel['value']?.toString() == _channel)) {
            _channel = _channels.isEmpty
                ? 'toko'
                : (_channels.first['value']?.toString() ?? 'toko');
          }
        }
        _warehouseId = warehouseId;
        _catalogLoading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _catalogLoading = false;
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  List<Map<String, dynamic>> get _filteredCatalog {
    final query = _catalogQuery.trim().toLowerCase();
    if (query.isEmpty) return _catalog;
    return _catalog.where((product) {
      return (product['name'] ?? '').toString().toLowerCase().contains(query) ||
          (product['sku'] ?? '').toString().toLowerCase().contains(query);
    }).toList();
  }

  String _mediaUrl(String? path) {
    return stockProductMediaUrl(path, baseUrl: widget.api.baseUrl);
  }

  String _displayDate(String value) {
    final date = DateTime.tryParse(value);
    if (date == null) return value;
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'Mei',
      'Jun',
      'Jul',
      'Agu',
      'Sep',
      'Okt',
      'Nov',
      'Des'
    ];
    return '${date.day.toString().padLeft(2, '0')} ${months[date.month - 1]} ${date.year}';
  }

  Future<void> _reloadCatalog(String warehouseId) async {
    if (warehouseId.isEmpty) return;
    setState(() {
      _catalogLoading = true;
      _catalogQuery = '';
      _items.clear();
    });
    try {
      final products = await widget.api.incomingProducts(
          branchId: widget.branchId, warehouseId: int.tryParse(warehouseId));
      if (!mounted) return;
      setState(() {
        _catalog = products.cast<Map<String, dynamic>>();
        _catalogLoading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _catalogLoading = false;
          _error = e.message;
        });
      }
    }
  }

  Future<void> _addCatalogProduct(Map<String, dynamic> product) async {
    // Stok per produk; varian hanya pembeda gambar.
    final qty = TextEditingController(text: '1');
    final cost = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(productDisplayName(product)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: qty,
                keyboardType: TextInputType.number,
                decoration: appFieldDecoration(context, label: 'Jumlah'),
              ),
              if (widget.kind == 'incoming') ...[
                const SizedBox(height: 8),
                TextField(
                  controller: cost,
                  keyboardType: TextInputType.number,
                  decoration: appFieldDecoration(context,
                          label: 'Harga beli (opsional)')
                      .copyWith(prefixText: 'Rp '),
                ),
              ],
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Batal')),
            FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Tambah')),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    final quantity = int.tryParse(qty.text) ?? 0;
    if (quantity <= 0) return;
    setState(() {
      _items.add({
        'product_id': product['id'],
        'name': product['name'],
        'photo_path': stockProductPhotoPath(product),
        'variant_label': null,
        'quantity': quantity,
        if (widget.kind == 'incoming' && cost.text.trim().isNotEmpty)
          'cost': double.tryParse(cost.text.replaceAll('.', '')) ?? 0,
      });
    });
  }

  int get _totalQuantity =>
      _items.fold<int>(0, (sum, item) => sum + asNum(item['quantity']).round());

  Widget _cartBar(BuildContext context) {
    final accent = _inOutAccent(widget.kind);
    return GlassCard(
      key: const ValueKey('inventory-inout-cart-bar'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      radius: 16,
      onTap: _items.isEmpty ? null : _showCartSheet,
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              color: accent.withValues(alpha: .12),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(Icons.shopping_cart_outlined, size: 19, color: accent),
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                    widget.kind == 'incoming'
                        ? 'Keranjang Masuk'
                        : 'Keranjang Keluar',
                    style: TextStyle(
                        color: accent,
                        fontSize: TaskTypography.secondary,
                        fontWeight: FontWeight.w800)),
                Text(
                    _items.isEmpty
                        ? 'Belum ada produk dipilih'
                        : '${_items.length} produk · $_totalQuantity pcs',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                        fontSize: TaskTypography.micro,
                        color: taskMuted(context))),
              ],
            ),
          ),
          Text('Lihat',
              style: TextStyle(
                  color: accent,
                  fontSize: TaskTypography.secondary,
                  fontWeight: FontWeight.w800)),
          const SizedBox(width: 3),
          Icon(Icons.chevron_right, color: accent),
        ],
      ),
    );
  }

  Future<void> _showCartSheet() async {
    final accent = _inOutAccent(widget.kind);
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => StatefulBuilder(
        builder: (sheetContext, setSheetState) {
          final totalQty = _items.fold<int>(
              0, (sum, row) => sum + asNum(row['quantity']).toInt());
          return Container(
            key: const ValueKey('inventory-inout-cart-sheet'),
            height: MediaQuery.sizeOf(sheetContext).height * 0.92,
            decoration: BoxDecoration(
              color: pageBg(sheetContext),
              borderRadius:
                  const BorderRadius.vertical(top: Radius.circular(24)),
            ),
            child: SafeArea(
              top: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.fromLTRB(6, 10, 12, 10),
                    decoration: BoxDecoration(
                      color: taskSurface(sheetContext),
                      borderRadius:
                          const BorderRadius.vertical(top: Radius.circular(24)),
                      border: Border(
                        bottom: BorderSide(color: taskBorder(sheetContext)),
                      ),
                    ),
                    child: Row(
                      children: [
                        IconButton(
                          onPressed: () => Navigator.pop(sheetContext),
                          icon: const Icon(Icons.arrow_back_rounded, size: 22),
                          tooltip: 'Tutup keranjang',
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                widget.kind == 'incoming'
                                    ? 'Keranjang Masuk'
                                    : 'Keranjang Keluar',
                                style: TextStyle(
                                  color: accent,
                                  fontSize: TaskTypography.largeBody,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              Text(
                                '${_items.length} produk · $totalQty pcs',
                                style: TextStyle(
                                  color: taskMuted(sheetContext),
                                  fontSize: TaskTypography.micro,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: _items.isEmpty
                        ? const AppEmptyState(
                            icon: Icons.shopping_cart_outlined,
                            title: 'Keranjang kosong',
                            message: 'Pilih produk dari katalog untuk dicatat.',
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.all(12),
                            itemCount: _items.length,
                            separatorBuilder: (_, __) =>
                                const SizedBox(height: 8),
                            itemBuilder: (_, index) {
                              final item = _items[index];
                              final variant =
                                  (item['variant_label'] ?? '').toString();
                              final qty = asNum(item['quantity']).toInt();
                              final cost = asNum(item['cost'] ?? 0);
                              return AppListCard(
                                margin: EdgeInsets.zero,
                                child: Row(
                                  children: [
                                    _InventoryThumbnail(
                                        path: _mediaUrl(
                                            stockProductPhotoPath(item)),
                                        size: const Size(44, 44)),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(productDisplayName(item),
                                              maxLines: 2,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(
                                                  fontSize:
                                                      TaskTypography.secondary,
                                                  fontWeight: FontWeight.w800)),
                                          if (variant.isNotEmpty)
                                            Text(variant,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                    fontSize:
                                                        TaskTypography.micro,
                                                    color: taskMuted(
                                                        sheetContext))),
                                          if (widget.kind == 'incoming' &&
                                              cost > 0)
                                            Text('Modal: ${fmtRp(cost)}',
                                                style: TextStyle(
                                                    fontSize:
                                                        TaskTypography.micro,
                                                    color: accent,
                                                    fontWeight:
                                                        FontWeight.w700)),
                                        ],
                                      ),
                                    ),
                                    Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        IconButton(
                                          visualDensity: VisualDensity.compact,
                                          padding: EdgeInsets.zero,
                                          constraints: const BoxConstraints(
                                              minWidth: 30, minHeight: 30),
                                          onPressed: () {
                                            setState(() {
                                              if (qty <= 1) {
                                                _items.removeAt(index);
                                              } else {
                                                item['quantity'] = qty - 1;
                                              }
                                            });
                                            setSheetState(() {});
                                          },
                                          icon: const Icon(
                                              Icons.remove_circle_outline,
                                              size: 20),
                                          tooltip: 'Kurangi jumlah',
                                        ),
                                        InkWell(
                                          onTap: () async {
                                            await _editItem(item,
                                                withCost:
                                                    widget.kind == 'incoming');
                                            if (mounted) setSheetState(() {});
                                          },
                                          borderRadius:
                                              BorderRadius.circular(6),
                                          child: Padding(
                                            padding: const EdgeInsets.symmetric(
                                                horizontal: 6, vertical: 4),
                                            child: Text(
                                              '$qty',
                                              style: const TextStyle(
                                                fontSize: TaskTypography.body,
                                                fontWeight: FontWeight.w800,
                                                fontFeatures: [
                                                  FontFeature.tabularFigures()
                                                ],
                                              ),
                                            ),
                                          ),
                                        ),
                                        IconButton(
                                          visualDensity: VisualDensity.compact,
                                          padding: EdgeInsets.zero,
                                          constraints: const BoxConstraints(
                                              minWidth: 30, minHeight: 30),
                                          onPressed: () {
                                            setState(() {
                                              item['quantity'] = qty + 1;
                                            });
                                            setSheetState(() {});
                                          },
                                          icon: Icon(Icons.add_circle_outline,
                                              size: 20, color: accent),
                                          tooltip: 'Tambah jumlah',
                                        ),
                                      ],
                                    ),
                                    IconButton(
                                      onPressed: () async {
                                        await _editItem(item,
                                            withCost:
                                                widget.kind == 'incoming');
                                        if (mounted) setSheetState(() {});
                                      },
                                      icon: const Icon(Icons.edit_outlined,
                                          size: 18),
                                      tooltip: 'Ubah jumlah',
                                      visualDensity: VisualDensity.compact,
                                    ),
                                    IconButton(
                                      onPressed: () {
                                        setState(() => _items.removeAt(index));
                                        setSheetState(() {});
                                      },
                                      icon: const Icon(Icons.delete_outline,
                                          size: 18, color: kTaskTerracotta),
                                      tooltip: 'Hapus dari keranjang',
                                      visualDensity: VisualDensity.compact,
                                    ),
                                  ],
                                ),
                              );
                            },
                          ),
                  ),
                  Container(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                    decoration: BoxDecoration(
                      color: taskSurface(sheetContext),
                      border: Border(
                        top: BorderSide(color: taskBorder(sheetContext)),
                      ),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              'Total pcs',
                              style: TextStyle(
                                color: taskMuted(sheetContext),
                                fontSize: TaskTypography.label,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            Text(
                              '$totalQty pcs',
                              style: TextStyle(
                                color: ink(sheetContext),
                                fontSize: TaskTypography.largeBody,
                                fontWeight: FontWeight.w800,
                                fontFeatures: const [
                                  FontFeature.tabularFigures()
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        FilledButton.icon(
                          style: FilledButton.styleFrom(
                            minimumSize: const Size.fromHeight(50),
                            backgroundColor: accent,
                            foregroundColor: Colors.white,
                          ),
                          onPressed: (_saving || _items.isEmpty)
                              ? null
                              : () {
                                  Navigator.pop(sheetContext);
                                  _submit();
                                },
                          icon: const Icon(Icons.check_rounded, size: 19),
                          label: Text(widget.kind == 'incoming'
                              ? 'Simpan stok masuk'
                              : 'Simpan stok keluar'),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _addChannel() async {
    final name = await showDialog<String>(
      context: context,
      builder: (_) => const _AddChannelDialog(),
    );
    if (name == null || name.isEmpty || !mounted) return;
    try {
      final created = await widget.api.createChannel(name);
      if (!mounted) return;
      final createdData = created['data'];
      final createdRow = createdData is Map
          ? Map<String, dynamic>.from(createdData)
          : <String, dynamic>{};
      final createdValue =
          (createdRow['value']?.toString().trim().isNotEmpty ?? false)
              ? createdRow['value'].toString().trim()
              : _channelValue(name);
      createdRow['value'] = createdValue;
      createdRow['name'] =
          createdRow['name']?.toString().trim().isNotEmpty == true
              ? createdRow['name'].toString().trim()
              : name;

      List<Map<String, dynamic>> channels = [];
      try {
        final ch = await widget.api.channels();
        channels = ch
            .whereType<Map>()
            .map((row) => Map<String, dynamic>.from(row))
            .toList();
      } on ApiException {
        // POST sudah berhasil. Pertahankan item dari respons POST ketika
        // refresh GET tertunda atau gagal sesaat.
      }
      if (!mounted) return;
      if (!channels
          .any((row) => row['value']?.toString().trim() == createdValue)) {
        channels.add(createdRow);
      }
      setState(() {
        _channels = channels;
        _channel = createdValue;
      });
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  String _channelValue(String name) {
    final normalized = name
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '_')
        .replaceAll(RegExp(r'^_+|_+$'), '');
    return normalized.length > 30
        ? normalized.substring(0, 30).replaceFirst(RegExp(r'_+$'), '')
        : normalized;
  }

  /// Edit jumlah (dan harga beli untuk masuk) item yang sudah dipilih.
  Future<void> _editItem(Map<String, dynamic> item,
      {bool withCost = false}) async {
    final qty = TextEditingController(text: '${item['quantity']}');
    final cost = TextEditingController(
        text: withCost ? '${asNum(item['cost'] ?? 0)}' : '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(item['name']?.toString() ?? 'Ubah Produk'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if ((item['variant_label'] ?? '').toString().isNotEmpty)
                Text((item['variant_label'] ?? '').toString(),
                    style: TextStyle(
                        fontSize: TaskTypography.secondary,
                        color: taskMuted(context))),
              const SizedBox(height: 10),
              TextField(
                controller: qty,
                keyboardType: TextInputType.number,
                decoration: appFieldDecoration(context, label: 'Jumlah *'),
              ),
              if (withCost) ...[
                const SizedBox(height: 8),
                TextField(
                  controller: cost,
                  keyboardType: TextInputType.number,
                  decoration: appFieldDecoration(context,
                          label: 'Harga beli (opsional)')
                      .copyWith(prefixText: 'Rp '),
                ),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Simpan')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final newQty = int.tryParse(qty.text) ?? 0;
    if (newQty <= 0) return;
    setState(() {
      item['quantity'] = newQty;
      if (withCost) {
        item['cost'] = double.tryParse(cost.text.replaceAll('.', '')) ?? 0;
      }
    });
  }

  String get _selectedWarehouseName {
    for (final warehouse in _warehouses) {
      if ('${warehouse['id']}' == _warehouseId) {
        return warehouse['name']?.toString() ?? 'Gudang';
      }
    }
    return 'Pilih gudang';
  }

  Future<void> _submit() async {
    if (_items.isEmpty || _warehouseId.isEmpty) {
      setState(() => _error = 'Pilih gudang dan minimal satu item');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final body = {
        'branch_id': widget.branchId,
        'warehouse_id': int.parse(_warehouseId),
        'transaction_date': _transactionDate,
        if (_batch.trim().isNotEmpty) 'batch_number': _batch.trim(),
        if (_notes.trim().isNotEmpty) 'notes': _notes.trim(),
        'items': _items,
        if (widget.kind == 'outgoing') 'channel': _channel,
      };
      if (widget.kind == 'incoming') {
        await widget.api.createIncoming(body);
      } else {
        await widget.api.createOutgoing(body);
      }
      if (!mounted) return;
      Navigator.of(context).pop();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(widget.kind == 'incoming'
              ? 'Stok masuk diproses'
              : 'Stok keluar diproses')));
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = _inOutAccent(widget.kind);
    return Scaffold(
      extendBodyBehindAppBar: true,
      appBar: AppBar(
        backgroundColor: kTaskDark,
        elevation: 0,
        systemOverlayStyle: SystemUiOverlayStyle.light,
        foregroundColor: Colors.white,
        // Judul dijamin putih (theme global memakai denim).
        titleTextStyle: const TextStyle(
            color: Colors.white,
            fontSize: TaskTypography.appBarTitle,
            fontWeight: FontWeight.w700),
        flexibleSpace: Container(color: kTaskDark),
        title: Row(
          children: [
            Expanded(
              child: Text(_inOutLabel(widget.kind),
                  maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
            Text('${_items.length} item',
                style: const TextStyle(
                    color: Colors.white,
                    fontSize: TaskTypography.secondary,
                    fontWeight: FontWeight.w700)),
          ],
        ),
      ),
      body: _loading
          ? const UiLoadingState(label: 'Memuat formulir…')
          : (_error != null && _warehouses.isEmpty)
              ? UiErrorState(message: _error!, onRetry: () => _load())
              : UiTaskBody(
                  topPadding:
                      MediaQuery.of(context).padding.top + kToolbarHeight + 12,
                  footer: _cartBar(context),
                  action: FilledButton(
                    style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(52),
                        backgroundColor: accent,
                        foregroundColor: Colors.white),
                    onPressed: _saving ? null : _submit,
                    child: _saving
                        ? const SizedBox(
                            width: 22,
                            height: 22,
                            child: CircularProgressIndicator(strokeWidth: 2))
                        : Text(widget.kind == 'incoming'
                            ? 'Simpan stok masuk'
                            : 'Simpan stok keluar'),
                  ),
                  children: [
                    GlassCard(
                      padding: EdgeInsets.zero,
                      radius: 16,
                      child: Theme(
                        data: Theme.of(context)
                            .copyWith(dividerColor: Colors.transparent),
                        child: ExpansionTile(
                          key: const ValueKey('inventory-inout-details'),
                          initiallyExpanded: false,
                          tilePadding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 2),
                          childrenPadding:
                              const EdgeInsets.fromLTRB(12, 10, 12, 12),
                          leading:
                              Icon(Icons.inventory_2_outlined, color: accent),
                          title: Row(
                            children: [
                              Expanded(
                                child: Text(_selectedWarehouseName,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                        fontSize: TaskTypography.label,
                                        fontWeight: FontWeight.w800)),
                              ),
                              Text(_displayDate(_transactionDate),
                                  style: const TextStyle(
                                      fontSize: TaskTypography.secondary,
                                      fontWeight: FontWeight.w700)),
                            ],
                          ),
                          subtitle: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                  _batch.trim().isEmpty && _notes.trim().isEmpty
                                      ? 'Batch / catatan'
                                      : '${_batch.trim().isEmpty ? 'Tanpa batch' : _batch.trim()}${_notes.trim().isEmpty ? '' : ' · ${_notes.trim()}'}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis),
                            ],
                          ),
                          iconColor: accent,
                          collapsedIconColor: accent,
                          children: [
                            InkWell(
                              onTap: () async {
                                final picked = await showDatePicker(
                                    context: context,
                                    initialDate:
                                        DateTime.parse(_transactionDate),
                                    firstDate: DateTime(2020),
                                    lastDate: DateTime.now()
                                        .add(const Duration(days: 366)));
                                if (picked == null || !mounted) return;
                                setState(() => _transactionDate =
                                    '${picked.year.toString().padLeft(4, '0')}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}');
                              },
                              child: InputDecorator(
                                  decoration: appFieldDecoration(context,
                                      label: 'Tanggal',
                                      suffix: const Icon(
                                          Icons.calendar_today_outlined)),
                                  child: Text(_transactionDate)),
                            ),
                            const SizedBox(height: 8),
                            AppSelectField<String>(
                              value: _warehouseId.isEmpty ? null : _warehouseId,
                              decoration:
                                  appFieldDecoration(context, label: 'Gudang'),
                              items: [
                                for (final w in _warehouses)
                                  DropdownMenuItem(
                                      value: '${w['id']}',
                                      child: Text(w['name']?.toString() ?? '')),
                              ],
                              onChanged: (v) async {
                                final next = v ?? '';
                                setState(() => _warehouseId = next);
                                await _reloadCatalog(next);
                              },
                            ),
                            if (widget.kind == 'outgoing') ...[
                              const SizedBox(height: 8),
                              AppSelectField<String>(
                                value: _channel,
                                decoration: appFieldDecoration(context,
                                        label: 'Saluran')
                                    .copyWith(
                                        suffixIcon: IconButton(
                                  onPressed: _addChannel,
                                  icon: const Icon(Icons.add_circle_outline,
                                      size: 20, color: kTaskTerracotta),
                                  tooltip: 'Tambah saluran',
                                )),
                                items: [
                                  for (final c in _channels)
                                    DropdownMenuItem(
                                        value: c['value']?.toString() ?? '',
                                        child:
                                            Text(c['name']?.toString() ?? '')),
                                  if (_channels.isEmpty)
                                    const DropdownMenuItem(
                                        value: 'toko', child: Text('toko')),
                                ],
                                onChanged: (v) =>
                                    setState(() => _channel = v ?? 'toko'),
                              ),
                            ],
                            const SizedBox(height: 8),
                            TextField(
                              decoration: appHairlineFieldDecoration(context,
                                      hint: 'Contoh: BTH-001')
                                  .copyWith(
                                labelText: 'Nomor batch / nota (opsional)',
                                floatingLabelBehavior:
                                    FloatingLabelBehavior.always,
                              ),
                              style: TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                                color: ink(context),
                              ),
                              onChanged: (v) => _batch = v,
                            ),
                            const SizedBox(height: 8),
                            TextField(
                              decoration: appHairlineFieldDecoration(context,
                                      hint: 'Catatan mutasi…')
                                  .copyWith(
                                labelText: 'Keterangan',
                                floatingLabelBehavior:
                                    FloatingLabelBehavior.always,
                              ),
                              style: TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                                color: ink(context),
                              ),
                              onChanged: (v) => _notes = v,
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      onChanged: (value) =>
                          setState(() => _catalogQuery = value),
                      decoration: appFieldDecoration(context,
                          hint: 'Cari produk', icon: Icons.search_rounded),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 8),
                      Text(_error!,
                          style: TextStyle(
                              color: Theme.of(context).colorScheme.error)),
                    ],
                    const SizedBox(height: 10),
                    if (_catalogLoading)
                      const SizedBox(
                          height: 180,
                          child: UiLoadingState(label: 'Memuat produk…'))
                    else if (_filteredCatalog.isEmpty)
                      GlassCard(
                        padding: const EdgeInsets.all(20),
                        child: Text('Produk tidak ditemukan',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: taskMuted(context))),
                      )
                    else
                      GridView.builder(
                        key: const ValueKey('inventory-inout-catalog'),
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        padding: EdgeInsets.zero,
                        itemCount: _filteredCatalog.length,
                        gridDelegate:
                            const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 3,
                          mainAxisSpacing: 10,
                          crossAxisSpacing: 10,
                          // Kartu katalog in-out punya konten tetap (nama +
                          // stok + tombol tambah) sehingga butuh sel lebih
                          // tinggi daripada grid stok (0.64): 0.60 supaya
                          // tidak meluber di layar 320.
                          childAspectRatio: 0.60,
                        ),
                        itemBuilder: (_, index) {
                          final product = _filteredCatalog[index];
                          return GlassCard(
                            padding: EdgeInsets.zero,
                            radius: 12,
                            onTap: () => _addCatalogProduct(product),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                AspectRatio(
                                  aspectRatio: 1,
                                  child: ClipRRect(
                                    borderRadius: const BorderRadius.vertical(
                                        top: Radius.circular(12)),
                                    child: UiProductPhoto(
                                      path: _mediaUrl(
                                          stockProductPhotoPath(product)),
                                      baseUrl: '',
                                      fit: BoxFit.cover,
                                      label:
                                          'Foto ${productDisplayName(product)}',
                                    ),
                                  ),
                                ),
                                Padding(
                                  padding:
                                      const EdgeInsets.fromLTRB(7, 6, 6, 6),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(productDisplayName(product),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                              fontSize: TaskTypography.label,
                                              fontWeight: FontWeight.w800)),
                                      const SizedBox(height: 3),
                                      Row(
                                        children: [
                                          Expanded(
                                            child: Text(
                                                'Stok ${product['stock'] ?? 0}',
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                    fontSize: TaskTypography
                                                        .secondary,
                                                    color: taskMuted(context))),
                                          ),
                                          Container(
                                            width: 24,
                                            height: 24,
                                            decoration: BoxDecoration(
                                                color: accent,
                                                shape: BoxShape.circle),
                                            child: const Icon(Icons.add,
                                                size: 16, color: Colors.white),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    const SizedBox(height: 96),
                  ],
                ),
    );
  }
}

class _InventoryThumbnail extends StatelessWidget {
  const _InventoryThumbnail(
      {required this.path, this.size = const Size(40, 40)});
  final String path;
  final Size size;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: UiProductPhoto(
        path: path,
        baseUrl: '',
        width: size.width,
        height: size.height,
        fit: BoxFit.cover,
      ),
    );
  }
}

class _CatalogPicker extends StatefulWidget {
  const _CatalogPicker(
      {required this.products,
      required this.withCost,
      required this.accent,
      required this.title,
      required this.mediaUrl});
  final List<Map<String, dynamic>> products;
  final bool withCost;
  final Color accent;
  final String title;
  final String Function(String?) mediaUrl;

  @override
  State<_CatalogPicker> createState() => _CatalogPickerState();
}

class _CatalogPickerState extends State<_CatalogPicker> {
  final List<Map<String, dynamic>> _added = [];
  String _q = '';
  bool _cartExpanded = false;

  List<Map<String, dynamic>> get _filtered {
    final q = _q.trim().toLowerCase();
    if (q.isEmpty) return widget.products;
    return widget.products.where((p) {
      return (p['name'] ?? '').toString().toLowerCase().contains(q) ||
          (p['sku'] ?? '').toString().toLowerCase().contains(q);
    }).toList();
  }

  Future<void> _add(Map<String, dynamic> product) async {
    // Stok per produk; varian hanya pembeda gambar.
    final qty = TextEditingController(text: '1');
    final cost = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(product['name']?.toString() ?? ''),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: qty,
                keyboardType: TextInputType.number,
                decoration: appFieldDecoration(context, label: 'Jumlah'),
              ),
              if (widget.withCost) ...[
                const SizedBox(height: 8),
                TextField(
                  controller: cost,
                  keyboardType: TextInputType.number,
                  decoration: appFieldDecoration(context,
                          label: 'Harga beli (opsional)')
                      .copyWith(prefixText: 'Rp '),
                ),
              ],
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Batal')),
            FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Tambah')),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    final quantity = int.tryParse(qty.text) ?? 0;
    if (quantity <= 0) return;
    setState(() {
      _added.add({
        'product_id': product['id'],
        'name': product['name'],
        'photo_path': stockProductPhotoPath(product),
        'variant_label': null,
        'quantity': quantity,
        if (widget.withCost && cost.text.trim().isNotEmpty)
          'cost': double.tryParse(cost.text.replaceAll('.', '')) ?? 0,
      });
    });
  }

  Future<void> _editAddedItem(int index) async {
    final item = _added[index];
    final qty = TextEditingController(text: '${item['quantity']}');
    final cost = TextEditingController(
        text: widget.withCost ? '${asNum(item['cost'] ?? 0)}' : '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(item['name']?.toString() ?? 'Ubah Produk'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if ((item['variant_label'] ?? '').toString().isNotEmpty)
              Text((item['variant_label'] ?? '').toString(),
                  style: TextStyle(
                      fontSize: TaskTypography.secondary,
                      color: taskMuted(context))),
            const SizedBox(height: 10),
            TextField(
              controller: qty,
              keyboardType: TextInputType.number,
              decoration: appFieldDecoration(context, label: 'Jumlah *'),
            ),
            if (widget.withCost) ...[
              const SizedBox(height: 8),
              TextField(
                controller: cost,
                keyboardType: TextInputType.number,
                decoration:
                    appFieldDecoration(context, label: 'Harga beli (opsional)')
                        .copyWith(prefixText: 'Rp '),
              ),
            ],
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Simpan')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final newQty = int.tryParse(qty.text) ?? 0;
    if (newQty <= 0) return;
    setState(() {
      item['quantity'] = newQty;
      if (widget.withCost) {
        item['cost'] = double.tryParse(cost.text.replaceAll('.', '')) ?? 0;
      }
    });
  }

  int get _totalQuantity =>
      _added.fold<int>(0, (sum, item) => sum + asNum(item['quantity']).round());

  Widget _cartBar(BuildContext context) {
    return GlassCard(
      key: const ValueKey('inventory-picker-cart-bar'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      radius: 16,
      onTap: _added.isEmpty ? null : () => setState(() => _cartExpanded = true),
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              color: widget.accent.withValues(alpha: .12),
              borderRadius: BorderRadius.circular(11),
            ),
            child: Icon(Icons.shopping_basket_outlined,
                size: 19, color: widget.accent),
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Keranjang',
                    style: TextStyle(
                        color: widget.accent,
                        fontSize: TaskTypography.secondary,
                        fontWeight: FontWeight.w800)),
                Text(
                    _added.isEmpty
                        ? 'Belum ada produk dipilih'
                        : '${_added.length} produk · $_totalQuantity pcs',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                        fontSize: TaskTypography.micro,
                        color: taskMuted(context))),
              ],
            ),
          ),
          Icon(Icons.keyboard_arrow_up,
              color: _added.isEmpty ? taskMuted(context) : widget.accent),
        ],
      ),
    );
  }

  Widget _cartPanel(BuildContext context) {
    final maxHeight = MediaQuery.sizeOf(context).height * .42;
    return GlassCard(
      key: const ValueKey('inventory-picker-cart-panel'),
      padding: const EdgeInsets.fromLTRB(12, 10, 8, 8),
      radius: 16,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxHeight.clamp(220, 340)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.shopping_basket_outlined,
                    size: 19, color: widget.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('Keranjang · ${_added.length} produk',
                      style: TextStyle(
                          color: widget.accent,
                          fontSize: TaskTypography.label,
                          fontWeight: FontWeight.w800)),
                ),
                IconButton(
                  onPressed: () => setState(() => _cartExpanded = false),
                  icon: const Icon(Icons.keyboard_arrow_down_rounded),
                  tooltip: 'Tutup keranjang',
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
            const Divider(height: 8),
            Expanded(
              child: ListView.separated(
                shrinkWrap: true,
                padding: const EdgeInsets.only(top: 2),
                itemCount: _added.length,
                separatorBuilder: (_, __) => const Divider(height: 8),
                itemBuilder: (_, index) {
                  final item = _added[index];
                  final variant = (item['variant_label'] ?? '').toString();
                  return Row(
                    children: [
                      Container(
                        width: 32,
                        height: 38,
                        decoration: BoxDecoration(
                          color: widget.accent.withValues(alpha: .12),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Icon(Icons.inventory_2_outlined,
                            size: 17, color: widget.accent),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(item['name']?.toString() ?? '',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                    fontSize: TaskTypography.secondary,
                                    fontWeight: FontWeight.w700)),
                            Text(
                                '${variant.isEmpty ? '' : '$variant · '}${item['quantity']} pcs',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                    fontSize: TaskTypography.micro,
                                    color: taskMuted(context))),
                          ],
                        ),
                      ),
                      IconButton(
                        onPressed: () => _editAddedItem(index),
                        icon: const Icon(Icons.edit_outlined, size: 18),
                        tooltip: 'Ubah jumlah di keranjang',
                        visualDensity: VisualDensity.compact,
                      ),
                      IconButton(
                        onPressed: () => setState(() => _added.removeAt(index)),
                        icon: const Icon(Icons.delete_outline, size: 18),
                        tooltip: 'Hapus dari keranjang',
                        visualDensity: VisualDensity.compact,
                      ),
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      extendBodyBehindAppBar: true,
      appBar: AppBar(
        backgroundColor: kTaskDark,
        elevation: 0,
        systemOverlayStyle: SystemUiOverlayStyle.light,
        foregroundColor: Colors.white,
        titleTextStyle: const TextStyle(
            color: Colors.white,
            fontSize: TaskTypography.appBarTitle,
            fontWeight: FontWeight.w700),
        flexibleSpace: Container(color: kTaskDark),
        title: Text(widget.title),
        actions: [
          TextButton(
            onPressed:
                _added.isEmpty ? null : () => Navigator.pop(context, _added),
            style: TextButton.styleFrom(foregroundColor: Colors.white),
            child: Text('Selesai (${_added.length})'),
          ),
        ],
      ),
      body: Stack(
        children: [
          Column(
            children: [
              Padding(
                padding: EdgeInsets.fromLTRB(
                    12,
                    MediaQuery.of(context).padding.top + kToolbarHeight + 12,
                    12,
                    0),
                child: TextField(
                  onChanged: (v) => setState(() => _q = v),
                  decoration: appFieldDecoration(context,
                      hint: 'Cari produk', icon: Icons.search_rounded),
                ),
              ),
              Expanded(
                child: _filtered.isEmpty
                    ? const Center(child: Text('Produk tidak ditemukan'))
                    : GridView.builder(
                        padding: EdgeInsets.fromLTRB(
                            12, 0, 12, _cartExpanded ? 284 : 96),
                        itemCount: _filtered.length,
                        gridDelegate:
                            const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 3,
                          mainAxisSpacing: 10,
                          crossAxisSpacing: 10,
                          childAspectRatio: 0.64,
                        ),
                        itemBuilder: (_, i) {
                          final p = _filtered[i];
                          return GlassCard(
                            padding: EdgeInsets.zero,
                            radius: 16,
                            onTap: () => _add(p),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                AspectRatio(
                                  aspectRatio: 1,
                                  child: UiProductPhoto(
                                    path: widget
                                        .mediaUrl(stockProductPhotoPath(p)),
                                    baseUrl: '',
                                    fit: BoxFit.cover,
                                    label: 'Foto ${productDisplayName(p)}',
                                  ),
                                ),
                                Padding(
                                  padding: const EdgeInsets.all(8),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(productDisplayName(p),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                              fontSize:
                                                  TaskTypography.secondary,
                                              fontWeight: FontWeight.w700)),
                                      const SizedBox(height: 2),
                                      Text(
                                          'SKU ${p['sku'] ?? ''} · stok ${p['stock'] ?? 0}',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                              fontSize: TaskTypography.micro,
                                              color: taskMuted(context))),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ],
          ),
          Positioned(
            left: 12,
            right: 12,
            bottom: 12 + MediaQuery.paddingOf(context).bottom,
            child: _cartExpanded ? _cartPanel(context) : _cartBar(context),
          ),
        ],
      ),
    );
  }
}

class _TransferSection extends StatefulWidget {
  const _TransferSection(
      {super.key,
      required this.api,
      required this.branchId,
      this.isOwner = false});
  final ApiClient api;
  final int branchId;
  final bool isOwner;

  @override
  State<_TransferSection> createState() => _TransferSectionState();
}

class _TransferSectionState extends State<_TransferSection> {
  String? _clientTransferId;
  String? _transferFingerprint;
  List<Map<String, dynamic>> _warehouses = [];
  List<Map<String, dynamic>> _targets = [];
  String _from = '';
  String _to = '';
  String _notes = '';
  final List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  bool _saving = false;
  String? _error;

  String _targetLabel(Map<String, dynamic> target) {
    final branchName = target['name']?.toString().trim();
    final warehouseName = target['warehouse_name']?.toString().trim();
    final labels = [
      if (branchName != null && branchName.isNotEmpty) branchName,
      if (warehouseName != null && warehouseName.isNotEmpty) warehouseName,
    ];
    return labels.isEmpty ? 'Lokasi tujuan' : labels.join(' · ');
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final rows = await widget.api.warehouses(widget.branchId);
      if (!mounted) return;
      setState(() {
        _warehouses = rows.cast<Map<String, dynamic>>();
        if (_warehouses.isNotEmpty) {
          _from = '${_warehouses.first['id']}';
        }
      });
      final targets = await widget.api.storeTargets();
      if (!mounted) return;
      setState(() {
        _targets = targets.cast<Map<String, dynamic>>();
        if (_targets.isNotEmpty && _to.isEmpty) {
          _to = '${_targets.first['warehouse_id']}';
        }
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickItem() async {
    List<dynamic> catalog;
    try {
      catalog = await widget.api.incomingProducts(
          branchId: widget.branchId, warehouseId: int.tryParse(_from));
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
      return;
    }
    if (!mounted) return;
    final result = await Navigator.of(context).push<List<Map<String, dynamic>>>(
      MaterialPageRoute(
        builder: (_) => _CatalogPicker(
            products: catalog.cast<Map<String, dynamic>>(),
            withCost: false,
            accent: kTaskDark,
            title: 'Transfer Stok',
            mediaUrl: (path) =>
                stockProductMediaUrl(path, baseUrl: widget.api.baseUrl)),
      ),
    );
    if (!mounted || result == null || result.isEmpty) return;
    setState(() => _items.addAll(result));
  }

  /// Edit jumlah (dan harga beli untuk masuk) item yang sudah dipilih.
  Future<void> _editItem(Map<String, dynamic> item,
      {bool withCost = false}) async {
    final qty = TextEditingController(text: '${item['quantity']}');
    final cost = TextEditingController(
        text: withCost ? '${asNum(item['cost'] ?? 0)}' : '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(item['name']?.toString() ?? 'Ubah Produk'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if ((item['variant_label'] ?? '').toString().isNotEmpty)
                Text((item['variant_label'] ?? '').toString(),
                    style: TextStyle(
                        fontSize: TaskTypography.secondary,
                        color: taskMuted(context))),
              const SizedBox(height: 10),
              TextField(
                controller: qty,
                keyboardType: TextInputType.number,
                decoration: appFieldDecoration(context, label: 'Jumlah *'),
              ),
              if (withCost) ...[
                const SizedBox(height: 8),
                TextField(
                  controller: cost,
                  keyboardType: TextInputType.number,
                  decoration: appFieldDecoration(context,
                          label: 'Harga beli (opsional)')
                      .copyWith(prefixText: 'Rp '),
                ),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Simpan')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final newQty = int.tryParse(qty.text) ?? 0;
    if (newQty <= 0) return;
    setState(() {
      item['quantity'] = newQty;
      if (withCost) {
        item['cost'] = double.tryParse(cost.text.replaceAll('.', '')) ?? 0;
      }
    });
  }

  Future<void> _submit() async {
    if (_saving) return;
    if (_from.isEmpty || _to.isEmpty || _from == _to || _items.isEmpty) {
      setState(() => _error = 'Pilih gudang asal/tujuan dan minimal satu item');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final body = {
        'from_warehouse_id': int.parse(_from),
        'to_warehouse_id': int.parse(_to),
        if (_notes.trim().isNotEmpty) 'notes': _notes.trim(),
        'items': [
          for (final item in _items)
            {
              'product_id': item['product_id'],
              if (item['variant_id'] != null) 'variant_id': item['variant_id'],
              'quantity': item['quantity'],
            },
        ],
      };
      final fingerprint = jsonEncode(body);
      if (_transferFingerprint != fingerprint) {
        _transferFingerprint = fingerprint;
        _clientTransferId = uuidV4();
      }
      body['client_transfer_id'] = _clientTransferId!;
      await widget.api.createInterStoreTransfer(body);
      if (!mounted) return;
      setState(() {
        _items.clear();
        _clientTransferId = null;
        _transferFingerprint = null;
      });
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Transfer diproses')));
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const UiLoadingState(label: 'Memuat pilihan transfer…');
    }
    if (_error != null && _warehouses.isEmpty) {
      return UiErrorState(message: _error!, onRetry: () => _load());
    }
    return UiTaskBody(
      summary:
          '${_items.length} produk · ${_items.fold<num>(0, (sum, item) => sum + asNum(item['quantity']))} pcs',
      action: FilledButton(
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
        onPressed: _saving ? null : _submit,
        child: _saving
            ? const SizedBox(
                width: 22,
                height: 22,
                child: CircularProgressIndicator(strokeWidth: 2))
            : const Text('Buat Transfer'),
      ),
      children: [
        AppSelectField<String>(
          value: _from.isEmpty ? null : _from,
          decoration: appFieldDecoration(context,
              label: 'Dari lokasi', icon: Icons.warehouse_outlined),
          items: [
            for (final w in _warehouses)
              DropdownMenuItem(
                  value: '${w['id']}',
                  child: Text(w['name']?.toString() ?? '')),
          ],
          onChanged: _saving
              ? null
              : (v) => setState(() {
                    _from = v ?? '';
                    _items.clear();
                    _error = null;
                  }),
        ),
        const SizedBox(height: 8),
        AppSelectField<String>(
          value: _to.isEmpty ? null : _to,
          decoration: appFieldDecoration(context,
              label: 'Ke lokasi tujuan', icon: Icons.place_outlined),
          items: [
            for (final t in _targets)
              DropdownMenuItem<String>(
                  value: '${t['warehouse_id']}', child: Text(_targetLabel(t))),
          ],
          onChanged: _saving ? null : (v) => setState(() => _to = v ?? ''),
        ),
        const SizedBox(height: 8),
        TextField(
          decoration: appHairlineFieldDecoration(
            context,
            hint: 'Keterangan transfer…',
          ).copyWith(
            labelText: 'Keterangan',
            floatingLabelBehavior: FloatingLabelBehavior.always,
          ),
          style: TextStyle(
              fontSize: 13.5, fontWeight: FontWeight.w600, color: ink(context)),
          onChanged: (v) => _notes = v,
        ),
        const SizedBox(height: 12),
        AppEyebrow(
          'Keranjang Transfer · ${_items.length} produk · ${_items.fold<int>(0, (sum, row) => sum + (asNum(row['quantity']).toInt()))} pcs',
          padding: const EdgeInsets.only(bottom: 6),
        ),
        FilledButton.icon(
          onPressed: _pickItem,
          icon: const Icon(Icons.add),
          label: const Text('Tambah Produk'),
        ),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(_error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ],
        if (_items.isEmpty)
          Container(
            margin: const EdgeInsets.only(top: 4),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: taskSurface(context),
              border: Border.all(color: taskBorder(context)),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Text('Belum ada produk. Ketuk Tambah Produk untuk memilih.',
                style: TextStyle(
                    fontSize: TaskTypography.micro, color: taskMuted(context))),
          ),
        for (final item in _items)
          AppListCard(
            onTap: () => _editItem(item, withCost: false),
            child: Row(
              children: [
                _InventoryThumbnail(
                    path: stockProductMediaUrl(stockProductPhotoPath(item),
                        baseUrl: widget.api.baseUrl),
                    size: const Size(40, 40)),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(item['name']?.toString() ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: TaskTypography.secondary,
                              fontWeight: FontWeight.w800,
                              color: ink(context))),
                      const SizedBox(height: 1),
                      Text(
                          '${item['variant_label'] ?? ''} · ${item['quantity']} pcs',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: TaskTypography.micro,
                              color: taskMuted(context))),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: () => _editItem(item, withCost: false),
                  icon: const Icon(Icons.edit_outlined, size: 18),
                  tooltip: 'Ubah jumlah',
                ),
                IconButton(
                  onPressed: () => setState(() => _items.remove(item)),
                  icon: const Icon(Icons.delete_outline, size: 19),
                  color: kTaskTerracotta,
                  tooltip: 'Hapus item',
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _OpnameSection extends StatefulWidget {
  const _OpnameSection({super.key, required this.api, required this.branchId});
  final ApiClient api;
  final int branchId;

  @override
  State<_OpnameSection> createState() => _OpnameSectionState();
}

class _OpnameSectionState extends State<_OpnameSection> {
  List<Map<String, dynamic>> _warehouses = [];
  String _warehouseId = '';
  final List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final rows = await widget.api.warehouses(widget.branchId);
      if (!mounted) return;
      setState(() {
        _warehouses = rows.cast<Map<String, dynamic>>();
        if (_warehouses.isNotEmpty && _warehouseId.isEmpty) {
          _warehouseId = '${_warehouses.first['id']}';
        }
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickItem() async {
    final warehouse = _warehouseId;
    if (_saving || warehouse.isEmpty) return;
    setState(() => _error = null);
    try {
      final rows = await widget.api.stockSnapshot(
          branchId: widget.branchId, warehouseId: int.parse(warehouse));
      if (!mounted || warehouse != _warehouseId) return;
      final result =
          await Navigator.of(context).push<List<Map<String, dynamic>>>(
        MaterialPageRoute(
          builder: (_) => _OpnamePicker(
              products: rows.cast<Map<String, dynamic>>(),
              baseUrl: widget.api.baseUrl),
        ),
      );
      if (!mounted || warehouse != _warehouseId || result == null) return;
      setState(() {
        for (final item in result) {
          _items.removeWhere((existing) =>
              existing['product_id'] == item['product_id'] &&
              existing['variant_id'] == item['variant_id']);
          _items.add(item);
        }
      });
    } catch (e) {
      if (mounted && warehouse == _warehouseId) {
        setState(() => _error = e is ApiException
            ? e.message
            : 'Gagal memuat stok. Coba tambah item kembali.');
      }
    }
  }

  Future<void> _editItem(Map<String, dynamic> item) async {
    final ctrl = TextEditingController(text: '${item['physical_stock'] ?? 0}');
    try {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text('Ubah stok fisik · ${item['name'] ?? ''}'),
          content: TextField(
            controller: ctrl,
            autofocus: true,
            keyboardType: TextInputType.number,
            decoration:
                appFieldDecoration(context, label: 'Stok fisik (dihitung)'),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Batal')),
            FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Simpan')),
          ],
        ),
      );
      if (ok != true || !mounted) return;
      final value = int.tryParse(ctrl.text) ?? -1;
      if (value < 0) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Jumlah harus angka 0 atau lebih')));
        return;
      }
      setState(() => item['physical_stock'] = value);
    } finally {
      ctrl.dispose();
    }
  }

  Future<void> _submit() async {
    if (_saving) return;
    if (_warehouseId.isEmpty || _items.isEmpty) {
      setState(() => _error = 'Pilih gudang dan minimal satu item');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.api.createOpname({
        'warehouse_id': int.parse(_warehouseId),
        'branch_id': widget.branchId,
        'items': [
          for (final item in _items)
            {
              'product_id': item['product_id'],
              if (item['variant_id'] != null) 'variant_id': item['variant_id'],
              'physical_stock': item['physical_stock'],
              'expected_stock': item['expected_stock'],
              'expected_revision': item['expected_revision'],
            },
        ],
      });
      if (!mounted) return;
      setState(() => _items.clear());
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Opname disimpan')));
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _opnameItemCard(Map<String, dynamic> item) {
    final expected = asNum(item['expected_stock']);
    final physical = asNum(item['physical_stock']);
    final difference = physical - expected;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    // Warna selisih memakai palet status stok yang sama (appStockStyle),
    // bukan salinan hex manual.
    final diffStyle = difference == 0
        ? appStockStyle(context, 1, 0)
        : appStockStyle(context, 0, 0);
    return AppListCard(
      onTap: () => _editItem(item),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _InventoryThumbnail(
            path: stockProductMediaUrl(stockProductPhotoPath(item),
                baseUrl: widget.api.baseUrl),
            size: const Size(40, 40),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item['name']?.toString() ?? '',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                        fontSize: TaskTypography.secondary,
                        fontWeight: FontWeight.w800,
                        color: ink(context))),
                const SizedBox(height: 4),
                Wrap(
                  spacing: 4,
                  runSpacing: 4,
                  children: [
                    AppStatusPill(
                      label: 'SISTEM ${expected.toInt()}',
                      fg: isDark
                          ? const Color(0xFFCBD5E1)
                          : const Color(0xFF334155),
                      bg: isDark
                          ? const Color(0x2ECBD5E1)
                          : const Color(0xFFE2E8F0),
                    ),
                    AppStatusPill(
                      label: 'FISIK ${physical.toInt()}',
                      fg: isDark
                          ? const Color(0xFF93C5FD)
                          : const Color(0xFF1D4ED8),
                      bg: isDark
                          ? const Color(0x2E93C5FD)
                          : const Color(0xFFDBEAFE),
                    ),
                    AppStatusPill(
                      label:
                          'SELISIH ${difference > 0 ? '+' : ''}${difference.toInt()}',
                      fg: diffStyle.fg,
                      bg: diffStyle.bg,
                    ),
                  ],
                ),
              ],
            ),
          ),
          IconButton(
            onPressed: () => setState(() => _items.remove(item)),
            icon: const Icon(Icons.delete_outline, size: 19),
            color: kTaskTerracotta,
            tooltip: 'Hapus item',
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const UiLoadingState(label: 'Memuat opname…');
    if (_error != null && _warehouses.isEmpty) {
      return UiErrorState(message: _error!, onRetry: () => _load());
    }
    return UiTaskBody(
      summary: '${_items.length} produk dihitung',
      action: FilledButton.icon(
        key: const ValueKey('opname-save-button'),
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
        onPressed: _saving ? null : _submit,
        icon: _saving
            ? const SizedBox(
                width: 22,
                height: 22,
                child: CircularProgressIndicator(strokeWidth: 2))
            : const Icon(Icons.save_outlined),
        label: const Text('Simpan Opname'),
      ),
      children: [
        AppSelectField<String>(
          value: _warehouseId.isEmpty ? null : _warehouseId,
          decoration: appFieldDecoration(context,
              label: 'Gudang', icon: Icons.warehouse_outlined),
          items: [
            for (final w in _warehouses)
              DropdownMenuItem(
                  value: '${w['id']}',
                  child: Text(w['name']?.toString() ?? '')),
          ],
          onChanged: _saving
              ? null
              : (v) => setState(() {
                    _warehouseId = v ?? '';
                    _items.clear();
                    _error = null;
                  }),
        ),
        const SizedBox(height: 12),
        FilledButton.icon(
          onPressed: _pickItem,
          icon: const Icon(Icons.add),
          label: const Text('Tambah Produk'),
        ),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(_error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ],
        for (final item in _items) _opnameItemCard(item),
      ],
    );
  }
}

class _AddChannelDialog extends StatefulWidget {
  const _AddChannelDialog();

  @override
  State<_AddChannelDialog> createState() => _AddChannelDialogState();
}

class _AddChannelDialogState extends State<_AddChannelDialog> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final name = _controller.text.trim();
    if (name.isNotEmpty) Navigator.pop(context, name);
  }

  @override
  Widget build(BuildContext context) {
    final canSubmit = _controller.text.trim().isNotEmpty;
    return AlertDialog(
      title: const Text('Tambah Saluran'),
      content: TextField(
        controller: _controller,
        autofocus: true,
        textInputAction: TextInputAction.done,
        onChanged: (_) => setState(() {}),
        onSubmitted: (_) => _submit(),
        decoration: appFieldDecoration(context, hint: 'Nama saluran'),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Batal')),
        FilledButton(
            onPressed: canSubmit ? _submit : null, child: const Text('Tambah')),
      ],
    );
  }
}

class _OpnamePicker extends StatefulWidget {
  const _OpnamePicker({required this.products, required this.baseUrl});
  final List<Map<String, dynamic>> products;
  final String baseUrl;

  @override
  State<_OpnamePicker> createState() => _OpnamePickerState();
}

class _OpnamePickerState extends State<_OpnamePicker> {
  final List<Map<String, dynamic>> _added = [];
  String _q = '';

  Future<void> _add(Map<String, dynamic> product) async {
    if (product['stock_revision'] == null) {
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Informasi'),
          content: const Text(
              'Snapshot stok tidak lengkap. Muat ulang daftar item.'),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Tutup')),
          ],
        ),
      );
      return;
    }
    // Opname per produk; varian tidak dipilih.
    final physical = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(product['name']?.toString() ?? ''),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: physical,
                keyboardType: TextInputType.number,
                decoration:
                    appFieldDecoration(context, label: 'Stok fisik (dihitung)'),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Batal')),
            FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Tambah')),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    final value = int.tryParse(physical.text) ?? -1;
    if (value < 0) {
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Periksa stok fisik'),
          content: const Text('Isi stok fisik dengan angka 0 atau lebih.'),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Tutup')),
          ],
        ),
      );
      return;
    }
    setState(() {
      _added.add({
        'product_id': product['product_id'] ?? product['id'],
        'name': product['name'],
        'photo_path': stockProductPhotoPath(product),
        'variant_label': null,
        'physical_stock': value,
        'expected_stock': int.tryParse('${product['quantity'] ?? 0}') ?? 0,
        'expected_revision': product['stock_revision'],
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final filtered = widget.products
        .where((p) =>
            _q.isEmpty ||
            (p['name'] ?? '')
                .toString()
                .toLowerCase()
                .contains(_q.toLowerCase()) ||
            (p['sku'] ?? '')
                .toString()
                .toLowerCase()
                .contains(_q.toLowerCase()))
        .toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Pilih Produk Opname'),
        actions: [
          TextButton(
            key: const ValueKey('opname-picker-done-button'),
            style: TextButton.styleFrom(foregroundColor: Colors.white),
            onPressed: _finish,
            child: Text('Selesai (${_added.length})'),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: TextField(
              onChanged: (v) => setState(() => _q = v),
              decoration: appFieldDecoration(context,
                  hint: 'Cari produk', icon: Icons.search_rounded),
            ),
          ),
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              itemCount: filtered.length,
              separatorBuilder: (_, __) => const SizedBox(height: 8),
              itemBuilder: (_, i) {
                final p = filtered[i];
                final photo = stockProductMediaUrl(stockProductPhotoPath(p),
                    baseUrl: widget.baseUrl);
                return AppListCard(
                  onTap: () => _add(p),
                  child: Row(
                    children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: SizedBox(
                          width: 40,
                          height: 40,
                          child: UiProductPhoto(
                            path: photo,
                            baseUrl: '',
                            width: 40,
                            height: 40,
                            fit: BoxFit.cover,
                            label: 'Foto ${productDisplayName(p)}',
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(productDisplayName(p),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                    fontSize: TaskTypography.secondary,
                                    fontWeight: FontWeight.w800,
                                    color: ink(context))),
                            const SizedBox(height: 1),
                            Text(
                                'SKU ${p['sku'] ?? ''} · stok sistem ${p['quantity'] ?? p['stock'] ?? 0}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                    fontSize: TaskTypography.micro,
                                    color: taskMuted(context))),
                          ],
                        ),
                      ),
                      const Icon(Icons.add_circle_outline,
                          size: 20, color: kTaskDark),
                    ],
                  ),
                );
              },
            ),
          ),
          SafeArea(
            top: false,
            minimum: const EdgeInsets.fromLTRB(12, 8, 12, 12),
            child: FilledButton.icon(
              key: const ValueKey('opname-picker-done-bottom-button'),
              onPressed: _added.isEmpty ? null : _finish,
              icon: const Icon(Icons.check),
              label: Text('Selesai memilih (${_added.length})'),
              style: FilledButton.styleFrom(
                  minimumSize: const Size.fromHeight(50)),
            ),
          ),
        ],
      ),
    );
  }

  void _finish() {
    if (_added.isNotEmpty) Navigator.pop(context, _added);
  }
}

class _BarcodeSection extends StatefulWidget {
  const _BarcodeSection({required this.api});
  final ApiClient api;

  @override
  State<_BarcodeSection> createState() => _BarcodeSectionState();
}

class _BarcodeSectionState extends State<_BarcodeSection> {
  final _search = TextEditingController();
  List<Map<String, dynamic>> _rows = [];
  bool _loading = true;
  String? _error;
  bool _printing = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await widget.api.barcodeItems(search: _search.text.trim());
      if (!mounted) return;
      setState(() => _rows = rows.cast<Map<String, dynamic>>());
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _print(Map<String, dynamic> row) async {
    setState(() => _printing = true);
    try {
      final printer = PrinterService();
      final devices = await printer.scan();
      if (devices.isEmpty) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
              content: Text('Tidak ada printer Bluetooth ditemukan')));
        }
        return;
      }
      await printer.connect(devices.first);
      await printer.printBarcode(
          code: row['barcode_value']?.toString() ??
              row['product_sku']?.toString() ??
              '',
          label: row['name']?.toString());
      await printer.disconnect();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Label barcode terkirim')));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('Cetak gagal: $e')));
      }
    } finally {
      if (mounted) setState(() => _printing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
          child: AppSearchField(
            controller: _search,
            hint: 'Cari produk / SKU / barcode',
            onSubmitted: (_) => _load(),
          ),
        ),
        Expanded(
          child: _loading
              ? const UiLoadingState(label: 'Memuat barcode…')
              : _error != null
                  ? UiErrorState(message: _error!, onRetry: _load)
                  : _rows.isEmpty
                      ? const AppEmptyState(
                          icon: Icons.qr_code_2,
                          title: 'Belum ada barcode',
                          message: 'Produk dengan barcode akan tampil di sini.')
                      : ListView.separated(
                          padding: const EdgeInsets.fromLTRB(12, 12, 12, 16),
                          itemCount: _rows.length,
                          separatorBuilder: (_, __) =>
                              const SizedBox(height: 8),
                          itemBuilder: (_, i) {
                            final r = _rows[i];
                            return AppListCard(
                              onTap: null,
                              child: Row(
                                children: [
                                  Container(
                                    width: 40,
                                    height: 40,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: kTaskDark.withValues(alpha: .10),
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: const Icon(Icons.qr_code_2,
                                        size: 18, color: kTaskDark),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(r['name']?.toString() ?? '',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                                fontSize:
                                                    TaskTypography.secondary,
                                                fontWeight: FontWeight.w800,
                                                color: ink(context))),
                                        const SizedBox(height: 1),
                                        Text(
                                            '${r['product_sku'] ?? ''} · ${r['variant_color'] ?? ''}',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                                fontSize: TaskTypography.micro,
                                                color: taskMuted(context))),
                                      ],
                                    ),
                                  ),
                                  _printing
                                      ? const SizedBox(
                                          width: 20,
                                          height: 20,
                                          child: CircularProgressIndicator(
                                              strokeWidth: 2))
                                      : IconButton(
                                          onPressed: () => _print(r),
                                          icon:
                                              const Icon(Icons.print, size: 18),
                                          tooltip: 'Cetak barcode'),
                                ],
                              ),
                            );
                          },
                        ),
        ),
      ],
    );
  }
}

/// Menu ikon untuk urutan. Label lengkap tersedia setelah menu dibuka, tetapi
/// halaman utama hanya memakai satu tombol kecil agar ruang stok tetap lega.
class _SortMenuButton extends StatelessWidget {
  const _SortMenuButton({required this.sort, required this.onChanged});

  final String sort;
  final ValueChanged<String> onChanged;

  static const _items = [
    (value: 'nama', label: 'Nama A–Z'),
    (value: 'nama_desc', label: 'Nama Z–A'),
    (value: 'stok_asc', label: 'Stok terendah'),
    (value: 'stok_desc', label: 'Stok tertinggi'),
  ];

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Tooltip(
      message: 'Urutkan stok',
      child: SizedBox(
        width: 40,
        height: 40,
        child: AppSelectField<String>(
          key: const ValueKey('inventory-sort-button'),
          value: sort,
          transparentField: true,
          showChevron: false,
          fieldChild: Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: dark ? kTaskDarkSurface : kTaskSurface,
              shape: BoxShape.circle,
              border: Border.all(color: dark ? kTaskDarkBorder : kTaskBorder),
            ),
            child: Icon(Icons.sort, size: 20, color: taskMuted(context)),
          ),
          items: [
            for (final item in _items)
              DropdownMenuItem<String>(
                  value: item.value, child: Text(item.label)),
          ],
          onChanged: (value) {
            if (value != null) onChanged(value);
          },
        ),
      ),
    );
  }
}
