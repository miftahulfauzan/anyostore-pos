import 'dart:convert';
import 'dart:math';

import 'package:path/path.dart';
import 'package:sqflite/sqflite.dart';

import 'api_client.dart';

/// Penyimpanan lokal transaksi offline + sinkronisasi otomatis.
class OfflineStore {
  static const _maxGenericCacheEntries = 500;
  static const _genericCachePruneInterval = 25;
  static Database? _db;
  static int _genericCacheWritesSincePrune = 0;

  static Future<void> _pruneGenericCache(Database db) async {
    await db.execute('''
      DELETE FROM generic_cache
      WHERE cache_key NOT IN (
        SELECT cache_key FROM generic_cache
        ORDER BY updated_at DESC, cache_key DESC
        LIMIT $_maxGenericCacheEntries
      )
    ''');
    _genericCacheWritesSincePrune = 0;
  }

  static Future<Database> _open() async {
    if (_db != null) return _db!;
    final path = join(await getDatabasesPath(), 'anyostore_offline.db');
    _db = await openDatabase(path, version: 5, onCreate: (db, version) async {
      await db.execute('''
        CREATE TABLE IF NOT EXISTS offline_transactions (
          client_transaction_id TEXT PRIMARY KEY,
          temp_invoice_no TEXT NOT NULL,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL,
          grand_total REAL NOT NULL DEFAULT 0
        )
      ''');
      await db.execute('''
        CREATE TABLE IF NOT EXISTS products_cache (
          branch_id INTEGER PRIMARY KEY,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          sync_date TEXT NOT NULL
        )
      ''');
      await db.execute('''
        CREATE TABLE IF NOT EXISTS generic_cache (
          cache_key TEXT PRIMARY KEY,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      ''');
      await db.execute(
          'CREATE INDEX IF NOT EXISTS idx_generic_cache_updated_at ON generic_cache(updated_at)');
      await db.execute('''
        CREATE TABLE IF NOT EXISTS offline_expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL,
          sync_date TEXT NOT NULL
        )
      ''');
    }, onUpgrade: (db, oldVersion, newVersion) async {
      if (oldVersion < 2) {
        await db.execute('''
          CREATE TABLE IF NOT EXISTS products_cache (
            branch_id INTEGER PRIMARY KEY,
            payload TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            sync_date TEXT NOT NULL
          )
        ''');
      }
      if (oldVersion < 3) {
        await db.execute('''
          CREATE TABLE IF NOT EXISTS generic_cache (
            cache_key TEXT PRIMARY KEY,
            payload TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');
      }
      if (oldVersion < 4) {
        await db.execute('''
          CREATE TABLE IF NOT EXISTS offline_expenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            payload TEXT NOT NULL,
            created_at TEXT NOT NULL,
            sync_date TEXT NOT NULL
          )
        ''');
      }
      if (oldVersion < 5) {
        await db.execute(
            'CREATE INDEX IF NOT EXISTS idx_generic_cache_updated_at ON generic_cache(updated_at)');
      }
    });
    await _pruneGenericCache(_db!);
    return _db!;
  }

  static Future<void> insert(Map<String, dynamic> payload, String tempInvoiceNo,
      {String? clientTransactionId, double grandTotal = 0}) async {
    final db = await _open();
    final id = clientTransactionId ??
        payload['client_transaction_id']?.toString() ??
        uuidV4Local();
    await db.insert('offline_transactions', {
      'client_transaction_id': id,
      'temp_invoice_no': tempInvoiceNo,
      'payload': jsonEncode({...payload, 'client_transaction_id': id}),
      'created_at': DateTime.now().toUtc().toIso8601String(),
      'grand_total': grandTotal,
    });
  }

  static Future<List<Map<String, dynamic>>> pending() async {
    final db = await _open();
    final rows =
        await db.query('offline_transactions', orderBy: 'created_at ASC');
    return rows;
  }

  static Future<int> count() async {
    final db = await _open();
    final rows =
        await db.rawQuery('SELECT COUNT(*) AS c FROM offline_transactions');
    return (rows.first['c'] as int?) ?? 0;
  }

  static Future<void> remove(String clientTransactionId) async {
    final db = await _open();
    await db.delete('offline_transactions',
        where: 'client_transaction_id = ?', whereArgs: [clientTransactionId]);
  }

  /// Simpan cache produk/gudang/pelanggan/pengaturan untuk buka cepat tanpa server.
  static Future<void> saveProductsCache(
      int branchId, String payload, String updatedAt, String syncDate) async {
    final db = await _open();
    await db.insert(
        'products_cache',
        {
          'branch_id': branchId,
          'payload': payload,
          'updated_at': updatedAt,
          'sync_date': syncDate,
        },
        conflictAlgorithm: ConflictAlgorithm.replace);
  }

  /// Baca cache produk untuk cabang; null kalau belum pernah disimpan.
  static Future<Map<String, dynamic>?> loadProductsCache(int branchId) async {
    final db = await _open();
    final rows = await db.query('products_cache',
        where: 'branch_id = ?', whereArgs: [branchId], limit: 1);
    if (rows.isEmpty) return null;
    final r = rows.first;
    return {
      'payload':
          jsonDecode(r['payload'] as String? ?? '{}') as Map<String, dynamic>,
      'updated_at': r['updated_at']?.toString() ?? '',
      'sync_date': r['sync_date']?.toString() ?? '',
    };
  }

  /// Simpan pengeluaran/pemasukan saat offline (sync otomatis nanti).
  static Future<void> insertExpense(Map<String, dynamic> payload) async {
    final db = await _open();
    await db.insert('offline_expenses', {
      'payload': jsonEncode(payload),
      'created_at': DateTime.now().toUtc().toIso8601String(),
      'sync_date': '',
    });
  }

  static Future<List<Map<String, dynamic>>> pendingExpenses() async {
    final db = await _open();
    final rows = await db.query('offline_expenses', orderBy: 'created_at ASC');
    return rows;
  }

  static Future<void> removeExpense(int id) async {
    final db = await _open();
    await db.delete('offline_expenses', where: 'id = ?', whereArgs: [id]);
  }

  static Future<int> countExpenses() async {
    final db = await _open();
    final rows =
        await db.rawQuery('SELECT COUNT(*) AS c FROM offline_expenses');
    return (rows.first['c'] as int?) ?? 0;
  }

  /// Total antrean offline (transaksi + pengeluaran/pemasukan).
  static Future<int> countAll() async {
    return await count() + await countExpenses();
  }

  /// Cache JSON generik (riwayat, laporan, detail produk/varian) untuk offline.
  static Future<void> cacheSet(String key, String payload) async {
    final db = await _open();
    await db.insert(
        'generic_cache',
        {
          'cache_key': key,
          'payload': payload,
          'updated_at': DateTime.now().toIso8601String(),
        },
        conflictAlgorithm: ConflictAlgorithm.replace);
    if (++_genericCacheWritesSincePrune >= _genericCachePruneInterval) {
      await _pruneGenericCache(db);
    }
  }

  static Future<Map<String, dynamic>?> cacheGet(String key) async {
    final db = await _open();
    final rows = await db.query('generic_cache',
        where: 'cache_key = ?', whereArgs: [key], limit: 1);
    if (rows.isEmpty) return null;
    final r = rows.first;
    return {
      'payload':
          jsonDecode(r['payload'] as String? ?? '{}') as Map<String, dynamic>,
      'updated_at': r['updated_at']?.toString() ?? '',
    };
  }
}

String uuidV4Local() {
  final r = Random.secure();
  final bytes = List<int>.generate(16, (_) => r.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

Future<int>? _syncExpensesInFlight;
Future<int>? _syncTransactionsInFlight;

/// Kirim semua pengeluaran/pemasukan antrean ke server.
/// Mengembalikan jumlah yang berhasil sync.
Future<int> syncOfflineExpenses(ApiClient api) {
  final inFlight = _syncExpensesInFlight;
  if (inFlight != null) return inFlight;
  final run = _runSyncOfflineExpenses(api).whenComplete(() {
    _syncExpensesInFlight = null;
  });
  _syncExpensesInFlight = run;
  return run;
}

Future<int> _runSyncOfflineExpenses(ApiClient api) async {
  final rows = await OfflineStore.pendingExpenses();
  var synced = 0;
  for (final row in rows) {
    try {
      final payload =
          jsonDecode(row['payload'] as String? ?? '{}') as Map<String, dynamic>;
      await api.createExpense(payload);
      await OfflineStore.removeExpense(int.parse('${row['id']}'));
      synced++;
    } on ApiException catch (e) {
      if (e.statusCode == null || e.statusCode! >= 500) break;
      continue;
    } catch (_) {
      break; // masih offline / jaringan bermasalah
    }
  }
  return synced;
}

/// Kirim semua transaksi antrean ke server (idempotent via client_transaction_id).
/// Mengembalikan jumlah yang berhasil sync.
Future<int> syncOfflineTransactions(ApiClient api) {
  final inFlight = _syncTransactionsInFlight;
  if (inFlight != null) return inFlight;
  final run = _runSyncOfflineTransactions(api).whenComplete(() {
    _syncTransactionsInFlight = null;
  });
  _syncTransactionsInFlight = run;
  return run;
}

Future<int> _runSyncOfflineTransactions(ApiClient api) async {
  final rows = await OfflineStore.pending();
  var synced = 0;
  for (final row in rows) {
    final id = row['client_transaction_id']?.toString() ?? '';
    if (id.isEmpty) continue;
    try {
      final payload =
          jsonDecode(row['payload'] as String? ?? '{}') as Map<String, dynamic>;
      await api.createTransaction(payload);
      await OfflineStore.remove(id);
      synced++;
    } on ApiException catch (e) {
      // 4xx = data ditolak server, lewati agar tidak menyumbat antrean lain.
      if (e.statusCode == null || e.statusCode! >= 500) break;
      continue;
    } catch (_) {
      break; // masih offline / jaringan bermasalah
    }
  }
  return synced;
}
