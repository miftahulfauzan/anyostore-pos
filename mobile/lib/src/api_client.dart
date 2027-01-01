import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'offline_status.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.statusCode, this.isNetwork = false});
  final String message;
  final int? statusCode;

  /// true kalau gagal karena jaringan (offline/timeout/koneksi putus).
  final bool isNetwork;
  @override
  String toString() => message;
}

class ApiClient {
  ApiClient({String? baseUrl, http.Client? httpClient})
      : baseUrl = baseUrl ??
            const String.fromEnvironment('API_URL',
                defaultValue: 'https://anyostore.id/api'),
        _httpClient = httpClient ?? http.Client();

  final String baseUrl;
  final http.Client _httpClient;
  String? _token;

  /// Toko/gudang aktif (owner memilih di Lainnya). Semua request otomatis
  /// membawa branch_id kalau belum diset eksplisit.
  int? activeBranchId;

  /// Dipanggil saat API mengembalikan 401 untuk mencoba refresh token.
  Future<bool> Function()? refreshHandler;

  /// Dipanggil setelah access token dan refresh token sama-sama tidak valid.
  /// AuthStore menggunakannya untuk mengembalikan aplikasi ke halaman login.
  Future<void> Function()? sessionExpiredHandler;

  Future<bool>? _refreshFuture;

  void setToken(String? token) => _token = token;
  String? get token => _token;

  /// URL absolut untuk file media (`/uploads/...`). Path dari setelan toko
  /// selalu relatif terhadap root server, bukan terhadap prefiks `/api`.
  String mediaUrl(String path) {
    final value = path.trim();
    if (value.isEmpty) return '';
    if (Uri.tryParse(value)?.hasScheme == true) return value;
    final root = baseUrl.replaceFirst(RegExp(r'/api/?$'), '');
    return value.startsWith('/') ? '$root$value' : '$root/$value';
  }

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        if (_token != null) 'Authorization': 'Bearer $_token',
      };

  Uri _uri(String path, [Map<String, String>? query]) {
    final parsed = Uri.parse('$baseUrl$path');
    final q = {
      ...parsed.queryParameters,
      ...?query,
    };
    if (activeBranchId != null && !q.containsKey('branch_id')) {
      q['branch_id'] = '$activeBranchId';
    }
    return parsed.replace(queryParameters: q.isEmpty ? null : q);
  }

  Map<String, dynamic> _withBranch(Map<String, dynamic> body) {
    if (activeBranchId == null || body.containsKey('branch_id')) return body;
    return {...body, 'branch_id': activeBranchId};
  }

  Future<Map<String, dynamic>> post(String path, Map<String, dynamic> body,
          {Map<String, String>? query}) =>
      _request(
        () => _httpClient.post(_uri(path, query),
            headers: _headers, body: jsonEncode(_withBranch(body))),
        allowEmptyResponse: path == '/inventory-control/opnames',
      );

  /// Dipakai untuk endpoint autentikasi refresh. Respons 401 dari endpoint
  /// ini harus berhenti di sini, bukan memicu refresh token lagi.
  Future<Map<String, dynamic>> postNoRefresh(
          String path, Map<String, dynamic> body) =>
      _request(
          () => _httpClient.post(_uri(path),
              headers: _headers, body: jsonEncode(_withBranch(body))),
          allowRefresh: false);

  Future<Map<String, dynamic>> put(String path, Map<String, dynamic> body) =>
      _request(() => _httpClient.put(_uri(path),
          headers: _headers, body: jsonEncode(_withBranch(body))));

  Future<Map<String, dynamic>> patch(String path, Map<String, dynamic> body) =>
      _request(() => _httpClient.patch(_uri(path),
          headers: _headers, body: jsonEncode(_withBranch(body))));

  Future<Map<String, dynamic>> delete(String path) =>
      _request(() => _httpClient.delete(_uri(path), headers: _headers));

  Future<Map<String, dynamic>> deleteWithQuery(
          String path, Map<String, String> query) =>
      _request(() => _httpClient.delete(_uri(path, query), headers: _headers));

  Future<Map<String, dynamic>> get(String path, [Map<String, String>? query]) =>
      _request(() => _httpClient.get(_uri(path, query), headers: _headers));

  Future<Map<String, dynamic>> _request(
    Future<http.Response> Function() run, {
    bool retried = false,
    bool allowRefresh = true,
    bool allowEmptyResponse = false,
  }) async {
    try {
      final res = await run().timeout(const Duration(seconds: 30));
      if (res.statusCode == 401 &&
          allowRefresh &&
          !retried &&
          refreshHandler != null) {
        var ok = false;
        try {
          ok = await _tryRefresh();
        } catch (_) {
          // Callback refresh yang gagal tetap diperlakukan sebagai sesi habis.
        }
        if (ok) {
          return _request(run,
              retried: true,
              allowRefresh: allowRefresh,
              allowEmptyResponse: allowEmptyResponse);
        }
        // Refresh gagal (token lama sudah tidak valid/kedaluwarsa).
        await _notifySessionExpired();
        throw _expiredException;
      }
      if (res.statusCode == 401 && allowRefresh) {
        await _notifySessionExpired();
        throw _expiredException;
      }
      OfflineStatus.offline.value = false;
      return _decode(res, allowEmptyResponse: allowEmptyResponse);
    } on ApiException {
      rethrow;
    } on TimeoutException {
      OfflineStatus.offline.value = true;
      throw ApiException('Waktu habis. Periksa koneksi internet Anda.',
          isNetwork: true);
    } on SocketException {
      OfflineStatus.offline.value = true;
      throw ApiException('Tidak ada koneksi internet.', isNetwork: true);
    } on http.ClientException {
      OfflineStatus.offline.value = true;
      throw ApiException('Koneksi gagal. Periksa internet Anda.',
          isNetwork: true);
    } catch (_) {
      OfflineStatus.offline.value = true;
      throw ApiException('Koneksi gagal. Coba lagi.', isNetwork: true);
    }
  }

  static final ApiException _expiredException =
      ApiException('Sesi berakhir. Silakan login ulang.', statusCode: 401);

  Future<bool> _tryRefresh() {
    final running = _refreshFuture;
    if (running != null) return running;
    final future = refreshHandler!();
    _refreshFuture = future;
    return future.whenComplete(() {
      if (identical(_refreshFuture, future)) _refreshFuture = null;
    });
  }

  Future<void> _notifySessionExpired() async {
    final handler = sessionExpiredHandler;
    try {
      if (handler != null) await handler();
    } catch (_) {
      // Jangan mengganti error sesi dengan error jaringan hanya karena proses
      // pembersihan token gagal sebagian.
    }
  }

  Map<String, dynamic> _decode(http.Response res,
      {bool allowEmptyResponse = false}) {
    if (allowEmptyResponse &&
        res.statusCode >= 200 &&
        res.statusCode < 300 &&
        res.body.trim().isEmpty) {
      return {};
    }
    Map<String, dynamic> data;
    try {
      data = jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {
      throw ApiException('Respons server tidak valid',
          statusCode: res.statusCode);
    }
    if (res.statusCode >= 400) {
      throw ApiException(
          data['message']?.toString() ?? 'Permintaan gagal (${res.statusCode})',
          statusCode: res.statusCode);
    }
    return data;
  }

  // ===== Auth =====
  Future<Map<String, dynamic>> loginPassword(String email, String password) =>
      postNoRefresh(
          '/auth/login?mobile=1', {'email': email, 'password': password});

  Future<Map<String, dynamic>> loginPin(String email, String pin) =>
      postNoRefresh('/auth/login-pin?mobile=1', {'email': email, 'pin': pin});

  Future<Map<String, dynamic>> me() => get('/auth/me');

  // ===== Katalog & data toko =====
  /// Cek versi produk (MAX updated_at) tanpa mengunduh daftar lengkap.
  Future<Map<String, dynamic>> productsVersion({required int branchId}) async {
    final res = await get('/products/version', {'branch_id': '$branchId'});
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<List<dynamic>> products({
    required int branchId,
    String search = '',
  }) =>
      productsByStatus(branchId: branchId, search: search, status: 'active');

  Future<List<dynamic>> productsByStatus({
    required int branchId,
    String search = '',
    String status = 'active',
  }) async {
    final res = await get('/products', {
      'limit': '500',
      'include_wholesale': '1',
      'branch_id': '$branchId',
      if (status.isNotEmpty) 'status': status,
      if (search.isNotEmpty) 'search': search,
    });
    return (res['data'] as List?) ?? [];
  }

  Future<List<dynamic>> productCategories() async {
    final res = await get('/products/categories');
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createCategory(String name, {String? color}) =>
      post('/products/categories', {'name': name, 'color': color});

  Future<Map<String, dynamic>> updateCategory(int id, String name,
          {String? color}) =>
      put('/products/categories/$id', {'name': name, 'color': color});

  Future<Map<String, dynamic>> reorderCategories(List<int> order) =>
      patch('/products/categories/reorder', {'order': order});

  Future<Map<String, dynamic>> deleteCategory(int id) =>
      delete('/products/categories/$id');

  Future<Map<String, dynamic>> createProduct(Map<String, dynamic> body) =>
      post('/products', body);

  Future<Map<String, dynamic>> updateProduct(
          int id, Map<String, dynamic> body) =>
      put('/products/$id', body);

  Future<Map<String, dynamic>> deleteProduct(int id, {int? branchId}) =>
      delete('/products/$id${branchId != null ? '?branch_id=$branchId' : ''}');

  Future<Map<String, dynamic>> copyProduct(int id, {int? branchId}) =>
      post('/products/$id/copy', {
        if (branchId != null) 'branch_id': branchId,
      });

  Future<Map<String, dynamic>> uploadProductMedia(
          int id, String mime, String base64,
          {int? branchId}) =>
      post('/products/$id/media-data', {
        'content_type': mime,
        'filename': 'media',
        'data_url': 'data:$mime;base64,$base64',
        if (branchId != null) 'branch_id': branchId,
      });

  Future<Map<String, dynamic>> uploadVariantPhoto(
          int productId, int variantId, String mime, String base64,
          {int? branchId}) =>
      post('/products/$productId/variants/$variantId/photo-data', {
        'content_type': mime,
        'filename': 'variant',
        'data_url': 'data:$mime;base64,$base64',
        if (branchId != null) 'branch_id': branchId,
      });

  Future<List<dynamic>> activityLogs(
      {String search = '', String action = ''}) async {
    final res = await get('/activity-logs', {
      if (search.isNotEmpty) 'search': search,
      if (action.isNotEmpty) 'action': action,
    });
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> backupNow() => get('/backup');

  Future<Map<String, dynamic>> deleteProductMedia(int id, int mediaId,
          {int? branchId}) =>
      delete(
          '/products/$id/media/$mediaId${branchId != null ? '?branch_id=$branchId' : ''}');

  Future<Map<String, dynamic>> product(int id, {required int branchId}) async {
    final res = await get('/products/$id', {'branch_id': '$branchId'});
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<List<dynamic>> warehouses(int branchId) async {
    final res = await get('/inventory/warehouses', {'branch_id': '$branchId'});
    return (res['data'] as List?) ?? [];
  }

  Future<List<dynamic>> allWarehouses() async {
    final res = await get('/inventory/warehouses/all');
    return (res['data'] as List?) ?? [];
  }

  Future<List<dynamic>> customers({String search = ''}) async {
    final res =
        await get('/customers', {if (search.isNotEmpty) 'search': search});
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createCustomer(Map<String, dynamic> body) =>
      post('/customers', body);

  Future<Map<String, dynamic>> updateCustomer(
          int id, Map<String, dynamic> body) =>
      put('/customers/$id', body);

  Future<Map<String, dynamic>> deleteCustomer(int id) =>
      delete('/customers/$id');

  // ===== Transaksi =====
  Future<Map<String, dynamic>> previewTransaction(
      Map<String, dynamic> body) async {
    final res = await post('/transactions/preview', body);
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> createTransaction(
      Map<String, dynamic> body) async {
    final res = await post('/transactions', body);
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  /// Reservasi nomor invoice untuk invoice yang dibagikan sebelum pembayaran.
  Future<Map<String, dynamic>> invoicePreview({
    required String clientTransactionId,
    int? branchId,
    String? transactionDate,
  }) async {
    final res = await post('/transactions/invoice-preview', {
      'client_transaction_id': clientTransactionId,
      if (branchId != null) 'branch_id': branchId,
      if (transactionDate != null) 'transaction_date': transactionDate,
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> holdTransaction(Map<String, dynamic> body) =>
      post('/transactions/hold', body);

  Future<List<dynamic>> pendingTransactions({int? branchId}) async {
    final res = await get('/transactions/pending',
        {if (branchId != null) 'branch_id': '$branchId'});
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> resumeTransaction(int id,
      {int? branchId}) async {
    final res = await post('/transactions/pending/$id/resume', {}, query: {
      if (branchId != null) 'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> deletePendingTransaction(int id,
      {int? branchId}) async {
    final res = await deleteWithQuery('/transactions/pending/$id', {
      if (branchId != null) 'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> fetchBackup() async {
    final res = await get('/backup');
    return res;
  }

  Future<Map<String, dynamic>> cancelTransaction(
    int id,
    List<Map<String, dynamic>> items,
    String reason, {
    int? branchId,
  }) =>
      put('/transactions/$id/cancel', {
        'items': items,
        'reason': reason,
        if (branchId != null) 'branch_id': branchId,
      });

  Future<(List<dynamic>, int)> transactionsPage({
    int page = 1,
    int limit = 50,
    String? dateFrom,
    String? dateTo,
    String? status,
    String? search,
    bool allBranches = false,
  }) async {
    final res = await get('/transactions', {
      'page': '$page',
      'limit': '$limit',
      if (allBranches) 'branch_id': 'all',
      if (dateFrom != null) 'date_from': dateFrom,
      if (dateTo != null) 'date_to': dateTo,
      if (status != null && status.isNotEmpty) 'status': status,
      if (search != null && search.isNotEmpty) 'search': search,
    });
    final totalPages = int.tryParse('${res['totalPages']}') ?? 1;
    return ((res['data'] as List?) ?? [], totalPages);
  }

  Future<Map<String, dynamic>> transactionDetail(int id,
      {int? branchId}) async {
    final res = await get(
        '/transactions/$id', {if (branchId != null) 'branch_id': '$branchId'});
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> updateTransactionDate(
    int id,
    String transactionDate, {
    int? branchId,
  }) =>
      put('/transactions/$id/date', {
        'transaction_date': transactionDate,
        if (branchId != null) 'branch_id': branchId,
      });

  Future<Map<String, dynamic>> updateTransactionNotes(
    int id,
    String? notes, {
    int? branchId,
  }) =>
      put('/transactions/$id/notes', {
        'notes': notes,
        if (branchId != null) 'branch_id': branchId,
      });

  Future<Map<String, dynamic>> updateTransactionPaymentMethod(
    int id, {
    required String paymentMethod,
    num? amountPaid,
    List<Map<String, dynamic>>? payments,
    int? branchId,
  }) =>
      put('/transactions/$id/payment-method', {
        'payment_method': paymentMethod,
        if (amountPaid != null) 'amount_paid': amountPaid,
        if (payments != null) 'payments': payments,
        if (branchId != null) 'branch_id': branchId,
      });

  Future<Map<String, dynamic>> receipt(int id) async {
    final res = await get('/printer/invoice/$id');
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  // ===== Retur =====
  Future<List<dynamic>> returnsList() async {
    final res = await get('/returns');
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createReturn(Map<String, dynamic> body) =>
      post('/returns', body);

  Future<Map<String, dynamic>> returnDetail(int id) async {
    final res = await get('/returns/$id');
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> approveReturn(int id) =>
      put('/returns/$id/approve', {});

  // ===== Laci kas =====
  Future<Map<String, dynamic>> cashDrawerOpen(double openingAmount) =>
      post('/cash-drawer/open', {'opening_amount': openingAmount});

  Future<Map<String, dynamic>> cashDrawerInOut(
          String type, double amount, String reason) =>
      post('/cash-drawer/$type', {'amount': amount, 'reason': reason});

  Future<Map<String, dynamic>> cashDrawerSummary() =>
      get('/cash-drawer/summary');

  /// Status laci + mutasi terbaru; tidak 404 saat laci belum dibuka.
  Future<Map<String, dynamic>> cashDrawerCurrent() async {
    final res = await get('/cash-drawer/current');
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> cashDrawerClose(
          double actualCash, String notes) =>
      put('/cash-drawer/close', {'actual_cash': actualCash, 'notes': notes});

  // ===== Dashboard =====
  Future<Map<String, dynamic>> dashboard({
    String? start,
    String? end,
    String? branchId,
  }) async {
    final res = await get('/dashboard', {
      if (start != null) 'start': start,
      if (end != null) 'end': end,
      if (branchId != null) 'branch_id': branchId,
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  /// Ringkasan komisi per cabang (owner) untuk dashboard "Semua Toko".
  Future<Map<String, dynamic>> commissionAllBranches({
    required String start,
    required String end,
  }) async {
    final res =
        await get('/commissions/all-branches', {'start': start, 'end': end});
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  // ===== Pegawai & pengaturan =====
  Future<List<dynamic>> users({int? branchId}) async {
    final res =
        await get('/users', {if (branchId != null) 'branch_id': '$branchId'});
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createUser(Map<String, dynamic> body) =>
      post('/users', body);

  Future<Map<String, dynamic>> updateUser(int id, Map<String, dynamic> body) =>
      put('/users/$id', body);

  Future<Map<String, dynamic>> resetPassword(int id, String newPassword) =>
      put('/users/$id/password', {'new_password': newPassword});

  Future<Map<String, dynamic>> setPin(int id, String pin,
          {String? currentPin}) =>
      put('/users/$id/pin', {
        'pin': pin,
        if (currentPin != null && currentPin.isNotEmpty)
          'current_pin': currentPin,
      });

  Future<Map<String, dynamic>> toggleUser(int id) =>
      put('/users/$id/toggle-active', {});

  Future<List<dynamic>> branches() async {
    final res = await get('/settings/branches');
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createBranch(Map<String, dynamic> body) =>
      post('/settings/branches', body);

  Future<Map<String, dynamic>> deleteBranch(int id) =>
      delete('/settings/branches/$id');

  Future<Map<String, dynamic>> storeSettings() async {
    final res = await get('/settings');
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> updateStoreSettings(Map<String, dynamic> body) =>
      put('/settings', body);

  /// Rekap stok masuk/keluar per batch (backend: GET /inventory/mutation-report).
  Future<Map<String, dynamic>> mutationReport({
    required String type,
    String? start,
    String? end,
    String? branchId,
    String? description,
    int limit = 500,
  }) =>
      get('/inventory/mutation-report', {
        'type': type,
        if (start != null) 'start': start,
        if (end != null) 'end': end,
        if (branchId != null) 'branch_id': branchId,
        if (description != null && description.isNotEmpty)
          'description': description,
        'limit': '$limit',
      });

  Future<List<dynamic>> mutationReportTargets({bool all = false}) async {
    final res = await get('/inventory/incoming/targets', {
      if (all) 'all': '1',
    });
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> deleteMutationBatch({
    required String type,
    required String batchId,
  }) =>
      delete('/inventory/mutation-report/$type/$batchId');

  Future<Map<String, dynamic>> updateProfile(
          {required String name, required String email, String? username}) =>
      put('/users/profile', {
        'name': name,
        'email': email,
        if (username != null && username.isNotEmpty) 'username': username,
      });

  Future<Map<String, dynamic>> changePassword(
          {required String current, required String next}) =>
      put('/users/profile/password',
          {'current_password': current, 'new_password': next});

  /// Upload logo via data-url (key: store_logo = logo aplikasi, invoice_logo = logo kepala invoice).
  Future<Map<String, dynamic>> uploadLogo(String mime, String base64,
          {String key = 'store_logo'}) =>
      post('/settings/logo-data', {
        'content_type': mime,
        'filename': 'logo',
        'data_url': 'data:$mime;base64,$base64',
        'key': key,
      });

  Future<Map<String, dynamic>> deleteInvoiceLogo() =>
      deleteWithQuery('/settings/logo', {'key': 'invoice_logo'});

  Future<Map<String, dynamic>> linkPageConfig(int branchId) =>
      get('/link-page/config', {'branch_id': '$branchId'});

  Future<Map<String, dynamic>> saveLinkPage(
          int branchId, Map<String, dynamic> config) =>
      put('/link-page', {'branch_id': branchId, ...config});

  Future<Map<String, dynamic>> uploadLinkPageAvatar(
          int branchId, String mime, String filename, String base64) =>
      post('/link-page/avatar', {
        'branch_id': branchId,
        'content_type': mime,
        'filename': filename,
        'data_url': 'data:$mime;base64,$base64',
      });

  Future<Map<String, dynamic>> uploadLinkPageMedia(
          String mime, String filename, String base64) =>
      post('/link-page/media', {
        'content_type': mime,
        'filename': filename,
        'data_url': 'data:$mime;base64,$base64',
      });

  Future<void> resetLinkPageStats(int branchId) async {
    await post('/link-page/stats/reset', {'branch_id': branchId});
  }

  // ===== Komisi =====
  Future<Map<String, dynamic>> commissions() async {
    final res = await get('/commissions');
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> createCommissionRule(
          Map<String, dynamic> body) =>
      post('/commissions/rules', body);

  Future<Map<String, dynamic>> deleteCommissionRule(int id) =>
      delete('/commissions/rules/$id');

  Future<Map<String, dynamic>> generateCommissions(Map<String, dynamic> body) =>
      post('/commissions/generate', body);

  Future<Map<String, dynamic>> commissionMine({
    required String start,
    required String end,
    int? branchId,
  }) async {
    final res = await get('/commissions/mine', {
      'start': start,
      'end': end,
      if (branchId != null) 'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> commissionReport({
    required String start,
    required String end,
    int? branchId,
  }) async {
    final res = await get('/commissions/report', {
      'start': start,
      'end': end,
      if (branchId != null) 'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  // ===== Promo =====
  Future<List<dynamic>> promotions() async {
    final res = await get('/promotions');
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createPromotion(Map<String, dynamic> body) =>
      post('/promotions', body);

  Future<Map<String, dynamic>> togglePromotion(int id) =>
      put('/promotions/$id/toggle-active', {});

  // ===== Keuangan =====
  Future<List<dynamic>> expenseCategories() async {
    final res = await get('/finance/expense-categories');
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createExpenseCategory(
          Map<String, dynamic> body) =>
      post('/finance/expense-categories', body);

  Future<List<dynamic>> expenses({String type = 'expense'}) async {
    final res = await get('/finance/expenses', {'type': type});
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> expensesPage({
    String type = 'expense',
    String? dateFrom,
    String? dateTo,
    int? categoryId,
    String? paymentMethod,
    String? search,
    int page = 1,
    int limit = 20,
  }) async {
    final res = await get('/finance/expenses', {
      'type': type,
      if (dateFrom != null && dateFrom.isNotEmpty) 'date_from': dateFrom,
      if (dateTo != null && dateTo.isNotEmpty) 'date_to': dateTo,
      if (categoryId != null) 'category_id': '$categoryId',
      if (paymentMethod != null && paymentMethod.isNotEmpty)
        'payment_method': paymentMethod,
      if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
      'page': '$page',
      'limit': '$limit',
    });
    return res;
  }

  Future<Map<String, dynamic>> createExpense(Map<String, dynamic> body) =>
      post('/finance/expenses', body);

  Future<Map<String, dynamic>> updateExpense(
          int id, Map<String, dynamic> body) =>
      put('/finance/expenses/$id', body);

  Future<Map<String, dynamic>> deleteExpense(int id) =>
      delete('/finance/expenses/$id');

  Future<Map<String, dynamic>> approveExpense(int id) =>
      put('/finance/expenses/$id/approve', {});

  Future<Map<String, dynamic>> profitLoss({
    required String start,
    required String end,
  }) async {
    final res = await get('/finance/profit-loss', {'start': start, 'end': end});
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  // ===== Inventory =====
  Future<Map<String, dynamic>> stockTotal({
    required int branchId,
    String search = '',
    bool allBranches = false,
    int? warehouseId,
  }) async {
    final res = await get('/inventory/stock-total', {
      'branch_id': allBranches ? 'all' : '$branchId',
      if (search.isNotEmpty) 'search': search,
      if (warehouseId != null) 'warehouse_id': '$warehouseId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<List<dynamic>> incomingProducts({
    required int branchId,
    int? warehouseId,
  }) async {
    final res = await get('/inventory/incoming/products', {
      'branch_id': '$branchId',
      if (warehouseId != null) 'warehouse_id': '$warehouseId',
    });
    return (res['data'] as List?) ?? [];
  }

  Future<List<dynamic>> channels() async {
    final res = await get('/inventory/channels');
    return (res['data'] as List?) ?? [];
  }

  /// Warehouse balances and revisions from the same server snapshot.
  Future<List<dynamic>> stockSnapshot({
    required int branchId,
    required int warehouseId,
  }) async {
    final res = await get('/inventory/stock', {
      'branch_id': '$branchId',
      'warehouse_id': '$warehouseId',
    });
    final rows = res['data'];
    if (rows is! List) throw ApiException('Respons stok tidak valid');
    return rows;
  }

  Future<Map<String, dynamic>> createChannel(String name) {
    final displayName = name.trim();
    final value = displayName.toLowerCase().replaceAll(
          RegExp(r'[^a-z0-9_]'),
          '_',
        );
    return post('/inventory/channels', {
      'value': value,
      'name': displayName,
    });
  }

  Future<Map<String, dynamic>> mutationsSummary({
    String? start,
    String? end,
    String? branchId,
  }) async {
    final res = await get('/inventory/mutations-summary', {
      if (start != null) 'start': start,
      if (end != null) 'end': end,
      if (branchId != null) 'branch_id': branchId,
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<List<dynamic>> stockByCategory({String? branchId}) async {
    final res = await get('/inventory/stock-by-category',
        {if (branchId != null) 'branch_id': branchId});
    return (res['data'] as List?) ?? [];
  }

  Future<List<dynamic>> topProductsOut({
    required String start,
    required String end,
    String? branchId,
  }) async {
    final res = await get('/inventory/top-products-out', {
      'start': start,
      'end': end,
      if (branchId != null) 'branch_id': branchId,
    });
    return (res['data'] as List?) ?? [];
  }

  Future<List<dynamic>> mutations({
    int page = 1,
    int limit = 50,
    String? type,
    String? dateFrom,
    String? dateTo,
    String? branchId,
  }) async {
    final res = await get('/inventory/mutations', {
      'page': '$page',
      'limit': '$limit',
      if (type != null && type.isNotEmpty) 'type': type,
      if (dateFrom != null) 'date_from': dateFrom,
      if (dateTo != null) 'date_to': dateTo,
      if (branchId != null) 'branch_id': branchId,
    });
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createIncoming(Map<String, dynamic> body) =>
      post('/inventory/incoming', body);

  Future<Map<String, dynamic>> createOutgoing(Map<String, dynamic> body) =>
      post('/inventory/outgoing', body);

  Future<Map<String, dynamic>> createTransfer(Map<String, dynamic> body) =>
      post('/inventory-control/transfers', body);

  Future<List<dynamic>> storeTargets() async {
    final res = await get('/inventory-control/store-targets');
    return (res['data'] as List?) ?? [];
  }

  Future<Map<String, dynamic>> createInterStoreTransfer(
          Map<String, dynamic> body) =>
      post('/inventory-control/transfers/inter-store', body);

  Future<Map<String, dynamic>> transferHistory({
    int page = 1,
    int limit = 25,
    String search = '',
    String status = '',
    String direction = '',
    String? start,
    String? end,
  }) =>
      get('/inventory-control/transfers/history', {
        'page': '$page',
        'limit': '$limit',
        if (search.isNotEmpty) 'search': search,
        if (status.isNotEmpty) 'status': status,
        if (direction.isNotEmpty) 'direction': direction,
        if (start != null) 'start': start,
        if (end != null) 'end': end,
      });

  Future<Map<String, dynamic>> cancelTransfer(int id, {String reason = ''}) =>
      post('/inventory-control/transfers/$id/cancel', {'reason': reason});

  Future<Map<String, dynamic>> createOpname(Map<String, dynamic> body) =>
      post('/inventory-control/opnames', body);

  Future<List<dynamic>> barcodeItems({String search = ''}) async {
    final res = await get(
        '/inventory/barcode-items', {if (search.isNotEmpty) 'search': search});
    return (res['data'] as List?) ?? [];
  }

  // ===== Laporan & Pajak =====
  Future<Map<String, dynamic>> reportSales({
    required String start,
    required String end,
    int? branchId,
  }) async {
    final res = await get('/reports/sales', {
      'start': start,
      'end': end,
      if (branchId != null) 'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> reportOverview({
    required String start,
    required String end,
    int? branchId,
    bool allBranches = false,
  }) async {
    final res = await get('/reports/overview', {
      'start': start,
      'end': end,
      if (allBranches)
        'branch_id': 'all'
      else if (branchId != null)
        'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> reportInsights({
    required String view,
    required String start,
    required String end,
    int? branchId,
    bool allBranches = false,
  }) async {
    final res = await get('/reports/insights', {
      'view': view,
      'start': start,
      'end': end,
      if (allBranches)
        'branch_id': 'all'
      else if (branchId != null)
        'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> reportDailyClosing({
    required String date,
    int? branchId,
    bool allBranches = false,
  }) async {
    final res = await get('/reports/daily-closing', {
      'date': date,
      if (allBranches)
        'branch_id': 'all'
      else if (branchId != null)
        'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, dynamic>> taxReport({
    required String start,
    required String end,
    int? branchId,
  }) async {
    final res = await get('/tax/report', {
      'start': start,
      'end': end,
      if (branchId != null) 'branch_id': '$branchId',
    });
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }
}
