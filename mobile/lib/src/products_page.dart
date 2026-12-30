// ignore_for_file: prefer_const_constructors

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'api_client.dart';
import 'app_ui.dart';
import 'auth_store.dart';
import 'branch_scope.dart';
import 'format.dart';
import 'printer_setup.dart';
import 'product_categories.dart';
import 'product_form_page.dart';
import 'task_ui.dart';
import 'ui_kit.dart';

class ProductsPage extends StatefulWidget {
  const ProductsPage({super.key, required this.api, required this.branchId});
  final ApiClient api;
  final int branchId;

  @override
  State<ProductsPage> createState() => _ProductsPageState();
}

class _ProductsPageState extends State<ProductsPage> {
  final _search = TextEditingController();
  List<Map<String, dynamic>> _rows = [];
  bool _loading = true;
  String? _error;
  bool _isOwner = false;
  List<Map<String, dynamic>> _branches = [];
  int? _branchId;
  String _status = 'active'; // active | inactive | all
  String _viewMode = 'list'; // list | grid

  int get _effectiveBranch => _branchId ?? widget.branchId;

  String _mediaUrl(String? path) => path == null || path.isEmpty
      ? ''
      : (widget.api.baseUrl.split('/api').first + path);

  @override
  void initState() {
    super.initState();
    _isOwner = context.read<AuthStore>().role == 'owner';
    if (_isOwner) _loadBranches();
    _load();
  }

  Future<void> _loadBranches() async {
    try {
      final rows = await widget.api.branches();
      if (mounted) {
        setState(() => _branches = rows.cast<Map<String, dynamic>>());
      }
    } catch (_) {}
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
      final rows = await widget.api.productsByStatus(
        branchId: _effectiveBranch,
        search: _search.text.trim(),
        status: _status,
      );
      if (!mounted) return;
      setState(() => _rows = rows.cast<Map<String, dynamic>>());
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => ProductFormPage(
          api: widget.api, branchId: _effectiveBranch, existing: existing),
    ));
    _load();
  }

  Future<void> _printLabel(Map<String, dynamic> row) async {
    await printNow(
      context,
      (printer, device) => printer.printPriceLabel(
        name: row['name']?.toString() ?? '',
        price: fmtRp(asNum(row['price'])),
        sku: row['sku']?.toString(),
        barcode: row['barcode']?.toString(),
      ),
      title: 'Cetak Label Harga (rak 40x30)',
    );
  }

  Future<void> _copy(Map<String, dynamic> r) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Salin produk?'),
        content: Text(
            'Membuat salinan "${r['name']}" (varian, harga grosir, dan foto ikut disalin; stok dimulai 0).'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Salin')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.api
          .copyProduct(int.parse('${r['id']}'), branchId: _effectiveBranch);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text(
              'Produk disalin. Periksa daftar untuk mengedit SKU/barcode')));
      _load();
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _delete(Map<String, dynamic> row) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hapus produk?'),
        content: Text('${row['name'] ?? ''} akan dihapus dari katalog.'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Hapus')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.api
          .deleteProduct(int.parse('${row['id']}'), branchId: _effectiveBranch);
      _load();
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  int get _lowStockCount => _rows.where((row) {
        final stock = asNum(row['stock']);
        final minStock =
            row['min_stock'] == null ? 5 : asNum(row['min_stock']).toInt();
        return stock <= minStock;
      }).length;

  Widget _productCard(Map<String, dynamic> row) {
    final name = productDisplayName(row);
    final sku = row['sku']?.toString().trim() ?? '';
    final category = productCategoryNames(row).join(', ');
    final stock = asNum(row['stock']).toInt();
    final minStock =
        row['min_stock'] == null ? 5 : asNum(row['min_stock']).toInt();
    final status = appStockStyle(context, stock, minStock);
    final isActive = row['is_active'] != false &&
        row['is_active'] != 0 &&
        '${row['is_active']}' != '0';
    final photo = _mediaUrl(row['photo_path']?.toString());
    final subtitle =
        [sku, category].where((part) => part.isNotEmpty).join(' · ');
    return AppListCard(
      onTap: () => _openForm(row),
      tint: taskSurface(context),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: SizedBox(
              width: 56,
              height: 56,
              child: UiProductPhoto(
                path: photo,
                baseUrl: '',
                width: 56,
                height: 56,
                fit: BoxFit.cover,
                label: 'Foto $name',
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: TaskTypography.label,
                              fontWeight: FontWeight.w800,
                              color: ink(context))),
                    ),
                    const SizedBox(width: 6),
                    // Harga panjang mengecil (scaleDown), bukan mendesak nama.
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerRight,
                      child: Text(fmtRp(asNum(row['price'])),
                          maxLines: 1,
                          style: TextStyle(
                              fontSize: TaskTypography.label,
                              fontWeight: FontWeight.w800,
                              fontFeatures: const [
                                FontFeature.tabularFigures()
                              ],
                              color: ink(context))),
                    ),
                  ],
                ),
                if (subtitle.isNotEmpty) ...[
                  const SizedBox(height: 1),
                  Text(subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                          fontSize: TaskTypography.micro,
                          color: taskMuted(context))),
                ],
                const SizedBox(height: 5),
                Wrap(
                  spacing: 5,
                  runSpacing: 4,
                  children: [
                    AppStatusPill(
                        label: '${status.label} · $stock',
                        fg: status.fg,
                        bg: status.bg),
                    if (!isActive)
                      Builder(builder: (chipCtx) {
                        final inactive = appActiveStyle(chipCtx, false);
                        return AppStatusPill(
                          label: inactive.label,
                          fg: inactive.fg,
                          bg: inactive.bg,
                        );
                      }),
                  ],
                ),
              ],
            ),
          ),
          AppKebab(
            tooltip: 'Aksi produk',
            onSelected: (value) {
              if (value == 'print') {
                _printLabel(row);
              } else if (value == 'copy') {
                _copy(row);
              } else if (value == 'delete') {
                _delete(row);
              }
            },
            items: const [
              PopupMenuItem(value: 'print', child: Text('Cetak label harga')),
              PopupMenuItem(value: 'copy', child: Text('Salin produk')),
              PopupMenuItem(value: 'delete', child: Text('Hapus produk')),
            ],
          ),
        ],
      ),
    );
  }

  Widget _productGridCard(Map<String, dynamic> row) {
    final name = productDisplayName(row);
    final stock = asNum(row['stock']).toInt();
    final minStock =
        row['min_stock'] == null ? 5 : asNum(row['min_stock']).toInt();
    final status = appStockStyle(context, stock, minStock);
    final isActive = row['is_active'] != false &&
        row['is_active'] != 0 &&
        '${row['is_active']}' != '0';
    final photo = _mediaUrl(row['photo_path']?.toString());
    return GlassCard(
      radius: 14,
      padding: EdgeInsets.zero,
      onTap: () => _openForm(row),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AspectRatio(
            aspectRatio: 1,
            child: ClipRRect(
              borderRadius:
                  const BorderRadius.vertical(top: Radius.circular(14)),
              child: UiProductPhoto(
                path: photo,
                baseUrl: '',
                fit: BoxFit.cover,
                label: 'Foto $name',
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(9, 8, 9, 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: TaskTypography.label,
                    fontWeight: FontWeight.w800,
                    color: ink(context),
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  fmtRp(asNum(row['price'])),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: TaskTypography.secondary,
                    fontWeight: FontWeight.w800,
                    fontFeatures: const [FontFeature.tabularFigures()],
                    color: kTaskDark,
                  ),
                ),
                const SizedBox(height: 4),
                Wrap(
                  spacing: 4,
                  runSpacing: 3,
                  children: [
                    AppStatusPill(
                      label: '${status.label} · $stock',
                      fg: status.fg,
                      bg: status.bg,
                    ),
                    if (!isActive)
                      Builder(builder: (chipCtx) {
                        final inactive = appActiveStyle(chipCtx, false);
                        return AppStatusPill(
                          label: inactive.label,
                          fg: inactive.fg,
                          bg: inactive.bg,
                        );
                      }),
                  ],
                ),
              ],
            ),
          ),
          const Spacer(),
          const Divider(height: 1),
          Row(
            children: [
              Expanded(
                child: IconButton(
                  tooltip: 'Edit produk',
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  onPressed: () => _openForm(row),
                  icon:
                      Icon(Icons.edit_outlined, size: 17, color: ink(context)),
                ),
              ),
              Expanded(
                child: IconButton(
                  tooltip: 'Cetak label',
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  onPressed: () => _printLabel(row),
                  icon:
                      Icon(Icons.print_outlined, size: 17, color: ink(context)),
                ),
              ),
              Expanded(
                child: IconButton(
                  tooltip: 'Salin produk',
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  onPressed: () => _copy(row),
                  icon:
                      Icon(Icons.copy_outlined, size: 17, color: ink(context)),
                ),
              ),
              Expanded(
                child: IconButton(
                  tooltip: 'Hapus produk',
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  onPressed: () => _delete(row),
                  icon: const Icon(Icons.delete_outline,
                      size: 17, color: kTaskTerracotta),
                ),
              ),
            ],
          ),
        ],
      ),
    );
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
              if (_isOwner)
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
                  child: AppSelectField<int?>(
                    value: _effectiveBranch,
                    decoration: appFieldDecoration(context,
                        label: 'Toko/Gudang', icon: Icons.storefront_outlined),
                    items: [
                      for (final b in _branches)
                        DropdownMenuItem<int?>(
                            value: int.tryParse('${b['id']}'),
                            child: Text(b['name']?.toString() ?? '')),
                    ],
                    onChanged: (v) async {
                      setState(() => _branchId = v);
                      if (v != null) await BranchScope.set(v);
                      await _load();
                    },
                  ),
                ),
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
                child: AppSearchField(
                  controller: _search,
                  hint: 'Cari nama / SKU / barcode',
                  onSubmitted: (_) => _load(),
                  onClear: _load,
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                child: Row(
                  children: [
                    Expanded(
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          for (final opt in const [
                            ('active', 'Aktif'),
                            ('inactive', 'Nonaktif'),
                            ('all', 'Semua'),
                          ])
                            ChoiceChip(
                              label: Text(opt.$2),
                              selected: _status == opt.$1,
                              visualDensity: VisualDensity.compact,
                              materialTapTargetSize:
                                  MaterialTapTargetSize.shrinkWrap,
                              onSelected: (selected) {
                                if (!selected || _status == opt.$1) return;
                                setState(() => _status = opt.$1);
                                _load();
                              },
                            ),
                        ],
                      ),
                    ),
                    IconButton(
                      tooltip: _viewMode == 'list'
                          ? 'Tampilan grid'
                          : 'Tampilan daftar',
                      onPressed: () => setState(() =>
                          _viewMode = _viewMode == 'list' ? 'grid' : 'list'),
                      icon: Icon(_viewMode == 'list'
                          ? Icons.grid_view_rounded
                          : Icons.view_list_rounded),
                    ),
                  ],
                ),
              ),
              if (!_loading && _error == null && _rows.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                  child: Row(
                    children: [
                      Icon(Icons.inventory_2_outlined,
                          size: 14, color: taskMuted(context)),
                      const SizedBox(width: 6),
                      Text('${_rows.length} produk',
                          style: TextStyle(
                              fontSize: TaskTypography.micro,
                              fontWeight: FontWeight.w800,
                              color: ink(context))),
                      if (_lowStockCount > 0) ...[
                        const SizedBox(width: 6),
                        // Warna "perlu restock" memakai palet status stok yang
                        // sama dengan pill di kartu (appStockStyle), bukan hex
                        // duplikat.
                        Builder(builder: (chipContext) {
                          final warn = appStockStyle(chipContext, 1, 5);
                          return AppStatusPill(
                            label: '$_lowStockCount perlu restock',
                            fg: warn.fg,
                            bg: warn.bg,
                          );
                        }),
                      ],
                    ],
                  ),
                ),
              Expanded(
                child: _loading
                    ? const UiLoadingState(label: 'Memuat produk…')
                    : _error != null
                        ? UiErrorState(message: _error!, onRetry: _load)
                        : _rows.isEmpty
                            ? AppEmptyState(
                                icon: Icons.inventory_2_outlined,
                                title: _status == 'inactive'
                                    ? 'Tidak ada produk nonaktif'
                                    : 'Belum ada produk',
                                message: _status == 'inactive'
                                    ? 'Semua produk di cabang ini sedang aktif.'
                                    : 'Tambahkan produk pertama untuk mulai berjualan.',
                                actionLabel: _status == 'inactive'
                                    ? null
                                    : 'Tambah produk',
                                onAction: _status == 'inactive'
                                    ? null
                                    : () => _openForm(),
                              )
                            : RefreshIndicator(
                                onRefresh: _load,
                                child: _viewMode == 'grid'
                                    ? GridView.builder(
                                        physics:
                                            const AlwaysScrollableScrollPhysics(),
                                        padding: const EdgeInsets.fromLTRB(
                                            12, 10, 12, 12),
                                        gridDelegate:
                                            const SliverGridDelegateWithFixedCrossAxisCount(
                                          crossAxisCount: 2,
                                          mainAxisSpacing: 10,
                                          crossAxisSpacing: 10,
                                          childAspectRatio: 0.56,
                                        ),
                                        itemCount: _rows.length,
                                        itemBuilder: (_, i) =>
                                            _productGridCard(_rows[i]),
                                      )
                                    : ListView(
                                        physics:
                                            const AlwaysScrollableScrollPhysics(),
                                        padding: const EdgeInsets.fromLTRB(
                                            12, 10, 12, 12),
                                        children: [
                                          for (final row in _rows)
                                            _productCard(row),
                                        ],
                                      ),
                              ),
              ),
              Padding(
                // Ruang bawah aman iPhone (home indicator).
                padding: EdgeInsets.fromLTRB(
                    12, 4, 12, 12 + MediaQuery.of(context).padding.bottom),
                child: FilledButton.icon(
                  onPressed: () => _openForm(),
                  style: FilledButton.styleFrom(
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12)),
                    minimumSize: const Size.fromHeight(48),
                  ),
                  icon: const Icon(Icons.add, size: 20),
                  label: const Text('Tambah Produk'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
