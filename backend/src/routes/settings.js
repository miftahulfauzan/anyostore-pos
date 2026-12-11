const express = require('express');
const db = require('../db');
const { additionalCategoriesSql, formatProductCategories, insertAdditionalCategories } = require('../product-categories');
const { authenticate, authorize } = require('../auth');
const { parseCatalogMinStock, isCatalogLowStockMode, readCatalogStockSettings } = require('../catalog-stock-settings');
const { catalogRuleValidators, readCatalogRules } = require('../catalog-rules');
const { assertValidUpload, createMediaUpload, decodeDataUpload, discardUploadedFile, persistUploadedFile, removeMedia, copyMediaFile } = require('../media-storage');
const { runBulkProductSync } = require('../product-sync');
const { money } = require('../money');

const router = express.Router();
router.use(authenticate);
const allowed = new Set(['allow_negative_stock','receipt_show_logo','receipt_show_address','receipt_show_wa','receipt_show_npwp','receipt_show_cashier','receipt_show_customer','receipt_show_payment','receipt_show_paid','receipt_show_change','receipt_title_info','receipt_title_products','receipt_label_invoice','receipt_label_date','receipt_label_cashier','receipt_label_customer','receipt_label_subtotal','receipt_label_discount','receipt_label_total','receipt_label_paid','receipt_label_change','receipt_closing','receipt_separator','receipt_font','receipt_margin','store_name','store_address','store_phone','store_email','store_tax_id','receipt_header','receipt_footer','receipt_note','printer_size','auto_print','theme','theme_sidebar_style','theme_font_scale','theme_custom_button','theme_custom_sidebar_top','theme_custom_sidebar_bottom','tax_rate','prices_include_tax','show_logo','show_qr','show_cashier','show_barcode','low_stock_alert','low_stock_email','order_prefix','invoice_prefix','whatsapp_number','whatsapp_number_2','whatsapp_number_3','whatsapp_numbers','landing_page_size','min_order_qty','marketplace_shopee_shop_id','marketplace_shopee_search_url','marketplace_tiktok_shop_url','marketplace_show_on_cards','ongkir_provider','rajaongkir_api_key','rajaongkir_origin_id','rajaongkir_origin_label','ongkir_couriers','daily_email_enabled','daily_email_to','daily_email_from','daily_email_time','daily_email_api_url','daily_email_api_key','payment_bank_accounts','payment_qris_image','payment_note']);
allowed.add('catalog_min_available_stock');
allowed.add('catalog_low_stock_mode');
for (const key of catalogRuleValidators.keys()) allowed.add(key);
const allowedThemes = new Set(['blue', 'ocean', 'cyan', 'teal', 'green', 'olive', 'indigo', 'purple', 'rose', 'crimson', 'sunset', 'amber', 'mocha', 'slate', 'custom']);
const dailyEmailKeys = new Set(['daily_email_enabled','daily_email_to','daily_email_from','daily_email_time','daily_email_api_url','daily_email_api_key']);
const DEFAULT_EMAIL_API_URL = 'https://api.resend.com/emails';
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const senderPattern = /^(?:[^<>]+\s)?<([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)>$|^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const profileKeys = new Set(['store_name', 'store_address', 'store_phone', 'store_email', 'store_tax_id']);
const logoUpload = createMediaUpload('logos', {
  fileSize: 5 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
});

function branchId(req) {
  const requested = Number(req.query.branch_id || req.body.branch_id || req.user.branch_id);
  if (req.user.role !== 'owner' && requested !== req.user.branch_id) throw Object.assign(new Error('Anda hanya dapat mengatur toko sendiri'), { status: 403 });
  return requested;
}

router.get('/branches', async (req, res, next) => {
  try {
    let rows;
    if (req.user.role === 'owner') {
      [rows] = await db.execute(
        'SELECT b.id,b.name,b.address,b.phone,b.email,b.npwp,b.pricing_tier_enabled,b.semi_grosir_enabled,b.is_active,b.type,(SELECT `value` FROM store_settings WHERE branch_id=b.id AND `key`=\'store_logo\' LIMIT 1) AS store_logo,(SELECT COUNT(*) FROM products WHERE branch_id=b.id) AS product_count,(SELECT COUNT(*) FROM users WHERE branch_id=b.id AND is_active=TRUE) AS user_count FROM branches b ORDER BY b.id'
      );
    } else if (req.user.role === 'gudang') {
      // Admin Gudang perlu melihat semua cabang tipe gudang (untuk Daftar Produk, Stok, dll).
      [rows] = await db.execute(
        'SELECT b.id,b.name,b.address,b.phone,b.email,b.npwp,b.pricing_tier_enabled,b.semi_grosir_enabled,b.is_active,b.type,(SELECT `value` FROM store_settings WHERE branch_id=b.id AND `key`=\'store_logo\' LIMIT 1) AS store_logo FROM branches b WHERE b.is_active=TRUE AND b.type=\'gudang\' ORDER BY b.id'
      );
    } else {
      [rows] = await db.execute('SELECT b.id,b.name,b.address,b.phone,b.email,b.npwp,b.pricing_tier_enabled,b.semi_grosir_enabled,b.is_active,b.type,(SELECT `value` FROM store_settings WHERE branch_id=b.id AND `key`=\'store_logo\' LIMIT 1) AS store_logo FROM branches b WHERE b.id=?', [req.user.branch_id]);
    }
    res.json({ success: true, data: rows });
  } catch (error) { next(error); }
});

// Ubah tipe cabang: toko / gudang
router.put('/branches/:id/type', authorize('owner'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const type = req.body.type;
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID tidak valid' });
    if (!['toko', 'gudang'].includes(type)) return res.status(400).json({ success: false, message: 'Tipe tidak valid' });
    if (id === req.user.branch_id) return res.status(400).json({ success: false, message: 'Tidak dapat mengubah tipe cabang yang sedang aktif' });
    const [r] = await db.execute('UPDATE branches SET type = ? WHERE id = ?', [type, id]);
    if (!r.affectedRows) return res.status(404).json({ success: false, message: 'Cabang tidak ditemukan' });
    res.json({ success: true, data: { id, type } });
  } catch (error) { next(error); }
});

router.put('/branches/:id/pricing', authorize('owner'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { semi_grosir_enabled: semiGrosirEnabled } = req.body;
    if (!Number.isInteger(id) || id < 1 || typeof semiGrosirEnabled !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Pengaturan harga tidak valid' });
    }
    const [branches] = await db.execute('SELECT id FROM branches WHERE id=?', [id]);
    if (!branches[0]) return res.status(404).json({ success: false, message: 'Toko tidak ditemukan' });
    await db.execute('UPDATE branches SET semi_grosir_enabled=? WHERE id=?', [semiGrosirEnabled ? 1 : 0, id]);
    res.json({ success: true, data: { id, semi_grosir_enabled: semiGrosirEnabled } });
  } catch (error) { next(error); }
});

router.delete('/branches/:id', authorize('owner'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID cabang tidak valid' });
    if (id === req.user.branch_id) return res.status(400).json({ success: false, message: 'Tidak dapat menghapus toko akun sendiri — pindah dulu' });
    const [branches] = await db.execute('SELECT id, is_active FROM branches WHERE id=?', [id]);
    if (!branches[0]) return res.status(404).json({ success: false, message: 'Toko tidak ditemukan' });
    const [activeBranches] = await db.execute('SELECT COUNT(*) AS cnt FROM branches WHERE is_active=TRUE');
    if (Number(activeBranches[0].cnt) <= 1) return res.status(400).json({ success: false, message: 'Tidak dapat menghapus toko terakhir' });
    const [checks] = await db.execute(
      `SELECT (SELECT COUNT(*) FROM transactions WHERE branch_id=?) AS trx, (SELECT COUNT(*) FROM users WHERE branch_id=? AND is_active=TRUE) AS users, (SELECT COUNT(*) FROM products WHERE branch_id=?) AS products`,
      [id, id, id]
    );
    if (Number(checks[0].trx) > 0) return res.status(400).json({ success: false, message: `Toko punya ${checks[0].trx} transaksi — tidak bisa dihapus. Nonaktifkan saja.` });

    // If branch is already inactive → hard delete (cascade all data)
    if (!branches[0].is_active) {
      await connection.beginTransaction();
      try {
        // Disable FK checks for this transaction so we can cascade freely
        await connection.execute('SET FOREIGN_KEY_CHECKS=0');

        // 1. Collect all product IDs and their media paths
        const [products] = await connection.execute('SELECT id FROM products WHERE branch_id=?', [id]);
        const productIds = products.map((p) => p.id);
        const mediaPaths = [];

        // 2. Collect media paths. Hapus file setelah commit agar rollback DB
        // tidak meninggalkan foto yang hilang.
        if (productIds.length) {
          const ph = productIds.map(() => '?').join(',');
          const [photos] = await connection.execute(`SELECT DISTINCT path FROM product_photos WHERE product_id IN (${ph}) AND path IS NOT NULL AND path <> ''`, productIds);
          mediaPaths.push(...photos.map((row) => row.path));
        }

        // 3. Hapus child product berdasarkan product_id (beberapa tabel tidak punya branch_id)
        if (productIds.length) {
          const placeholders = productIds.map(() => '?').join(',');
          const productChildTables = [
            'stock_mutations', 'warehouse_stocks', 'product_photos', 'transaction_items',
            'return_items', 'product_variants', 'wholesale_prices', 'supplier_products',
            'stock_opname_items', 'stock_transfer_items', 'purchase_order_items', 'product_additional_categories',
          ];
          for (const t of productChildTables) {
            await connection.execute(`DELETE FROM \`${t}\` WHERE product_id IN (${placeholders})`, productIds);
          }
        }

        // 4. Tabel child tanpa branch_id → hapus lewat parent milik cabang ini
        await connection.execute('DELETE FROM reseller_order_items WHERE order_id IN (SELECT id FROM reseller_orders WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM reseller_sessions WHERE account_id IN (SELECT id FROM reseller_accounts WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM customer_addresses WHERE account_id IN (SELECT id FROM reseller_accounts WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM commission_items WHERE record_id IN (SELECT id FROM commission_records WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM journal_entry_items WHERE journal_id IN (SELECT id FROM journal_entries WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM expense_schedules WHERE expense_id IN (SELECT id FROM expenses WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM cash_drawer_movements WHERE cash_drawer_id IN (SELECT id FROM cash_drawers WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM referrals WHERE referrer_id IN (SELECT id FROM customers WHERE branch_id=?) OR referred_id IN (SELECT id FROM customers WHERE branch_id=?)', [id, id]);
        await connection.execute('DELETE FROM supplier_products WHERE supplier_id IN (SELECT id FROM suppliers WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM refresh_tokens WHERE user_id IN (SELECT id FROM users WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM activity_logs WHERE user_id IN (SELECT id FROM users WHERE branch_id=?)', [id]);

        // 5. Tabel level cabang (punya branch_id) — child dulu, parent terakhir.
        // Pembayaran transaksi dan catatan komisi tidak memiliki branch_id,
        // jadi harus dihapus lewat parent-nya sebelum transaksi/user dihapus.
        await connection.execute('DELETE FROM transaction_payments WHERE transaction_id IN (SELECT id FROM transactions WHERE branch_id=?)', [id]);
        await connection.execute('DELETE FROM commission_records WHERE branch_id=?', [id]);
        // Tangkap mutasi yang mungkin tidak lagi punya product_id di katalog cabang.
        await connection.execute('DELETE FROM stock_mutations WHERE branch_id=?', [id]);

        const branchTables = [
          'reseller_stock_reservations', 'reseller_orders', 'reseller_accounts', 'reseller_sequences',
          'shipping_rates', 'invoice_reservations',
          'promotions', 'commission_rules',
          'purchase_orders', 'stock_transfers', 'stock_opnames',
          'cash_drawers', 'returns',
          'transactions', 'pending_transactions', 'invoice_sequences',
          'journal_entries', 'periods',
          'employee_schedules', 'shift_templates', 'shifts',
          'expense_budgets', 'expenses',
          'customers', 'suppliers', 'store_settings', 'warehouses',
          'users', 'products',
        ];
        for (const t of branchTables) {
          await connection.execute(`DELETE FROM \`${t}\` WHERE branch_id=?`, [id]);
        }

        await connection.execute('UPDATE catalog_sources SET branch_id=NULL WHERE branch_id=?', [id]);
        // Tabel branches memakai primary key `id`, bukan `branch_id`.
        await connection.execute('DELETE FROM branches WHERE id=?', [id]);

        // Re-enable FK checks
        await connection.execute('SET FOREIGN_KEY_CHECKS=1');

        await connection.commit();
        for (const path of mediaPaths) {
          try { await removeMedia(path); } catch (error) { console.error(`[settings] gagal membersihkan media ${path}:`, error.message); }
        }
        res.json({ success: true, data: { permanent: true, deleted_products: productIds.length } });
      } catch (err) {
        await connection.execute('SET FOREIGN_KEY_CHECKS=1').catch(() => {});
        await connection.rollback();
        throw err;
      }
      return;
    }

    // Otherwise → soft-delete (deactivate)
    await db.execute('UPDATE branches SET is_active=FALSE WHERE id=?', [id]);
    res.json({ success: true, data: { archived: { products: Number(checks[0].products), users: Number(checks[0].users) } } });
  } catch (error) { next(error); } finally { connection.release(); }
});

// File media setelan hanya boleh dihapus bila tidak ada baris setelan lain
// (cabang lain) yang masih memakai path yang sama.
async function mediaStillReferenced(publicPath, { branchId: ownerBranch, key: ownerKey }) {
  const [rows] = await db.execute(
    'SELECT COUNT(*) AS cnt FROM store_settings WHERE `value` = ? AND NOT (branch_id = ? AND `key` = ?)',
    [publicPath, ownerBranch, ownerKey],
  );
  return Number(rows[0]?.cnt || 0) > 0;
}

router.post('/branches', authorize('owner'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const {
      name,
      address,
      phone,
      email,
      npwp,
      pricing_tier_enabled: pricingEnabled = true,
      source_branch_id: sourceBranchId = null,
      price_multiplier: priceMultiplierRaw = 1,
      clone_photos: clonePhotos = true,
      type: branchType = 'toko',
    } = req.body;

    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Nama toko wajib diisi' });
    const bType = ['toko', 'gudang'].includes(branchType) ? branchType : 'toko';
    const multiplier = priceMultiplierRaw === '' || priceMultiplierRaw == null ? 1 : Number(priceMultiplierRaw);
    if (!Number.isFinite(multiplier) || multiplier <= 0) return res.status(400).json({ success: false, message: 'Pengali harga tidak valid' });
    const sourceId = sourceBranchId ? Number(sourceBranchId) : null;
    if (sourceId != null && !Number.isInteger(sourceId)) return res.status(400).json({ success: false, message: 'Cabang sumber tidak valid' });

    await connection.beginTransaction();

    if (sourceId) {
      const [sb] = await connection.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE', [sourceId]);
      if (!sb[0]) throw Object.assign(new Error('Cabang sumber tidak ditemukan'), { status: 404 });
    }

    const [branchResult] = await connection.execute(
      'INSERT INTO branches (name, address, phone, email, npwp, pricing_tier_enabled, is_active, type) VALUES (?,?,?,?,?,?,TRUE,?)',
      [name.trim(), address?.trim() || null, phone?.trim() || null, email?.trim() || null, npwp?.trim() || null, pricingEnabled ? 1 : 0, bType]
    );
    const newBranchId = branchResult.insertId;

    // Toko = gudang: satu gudang utama yang dinamai sama dengan toko.
    await connection.execute('INSERT INTO warehouses (branch_id, name, type, description) VALUES (?, ?, \'utama\', ?)', [newBranchId, name.trim(), 'Gudang utama toko']);
    const [warehouses] = await connection.execute('SELECT id FROM warehouses WHERE branch_id=? ORDER BY id LIMIT 1', [newBranchId]);
    const mainWarehouseId = warehouses[0]?.id;

    // seed default settings like migrasi 12
    const defaults = [
      ['store_name', name.trim()],
      ['store_address', address?.trim() || ''],
      ['store_phone', phone?.trim() || ''],
      ['store_email', email?.trim() || ''],
      ['printer_size', '80'],
      ['invoice_prefix', 'INV'],
    ];
    for (const [k, v] of defaults) {
      await connection.execute('INSERT INTO store_settings (branch_id, `key`, `value`) VALUES (?,?,?)', [newBranchId, k, v]);
    }

    let cloned = 0;
    if (sourceId) {
      const [products] = await connection.execute(
        `SELECT p.id, p.category_id, p.name, p.description, p.sku, p.barcode, p.price, p.cost, p.min_stock, p.gender, ${additionalCategoriesSql}
         FROM products p WHERE p.branch_id=? AND p.is_active=TRUE`, [sourceId]
      );

      for (const p of products) {
        const newPrice = money(Number(p.price) * multiplier);
        // avoid duplicate SKU globally (unique) – prefix with B- + branchId
        const baseSku = (p.sku || '').trim();
        const newSku = baseSku ? `B${newBranchId}-${baseSku}`.slice(0, 50) : null;
        const newBarcode = null; // barcode must stay unique – null for cloned

        // check duplicate sku collision
        if (newSku) {
          const [dup] = await connection.execute('SELECT id FROM products WHERE sku=? LIMIT 1', [newSku]);
          if (dup[0]) continue;
        }

        const [res] = await connection.execute(
          `INSERT INTO products (branch_id, category_id, name, description, sku, barcode, price, cost, stock, min_stock, gender, is_active)
           VALUES (?,?,?,?,?,?,?,?,0,?,?,TRUE)`,
          [newBranchId, p.category_id, p.name, p.description, newSku, newBarcode, newPrice, p.cost || 0, p.min_stock, p.gender]
        );
        const newProductId = res.insertId;
        await insertAdditionalCategories(connection, newProductId, formatProductCategories(p).category_ids.slice(1));

        const [variants] = await connection.execute('SELECT id, color, size, sku, barcode, stock, price FROM product_variants WHERE product_id=? AND is_active=TRUE', [p.id]);
        const variantMap = new Map();
        for (const v of variants) {
          const [vr] = await connection.execute(
            'INSERT INTO product_variants (product_id, size, color, sku, barcode, stock, price, is_active) VALUES (?,?,?,?,?,0,NULL,TRUE)',
            [newProductId, v.size || null, v.color || null, null, null]
          );
          variantMap.set(v.id, vr.insertId);
        }

        const [wholesale] = await connection.execute('SELECT min_qty, max_qty, price, variant_id FROM wholesale_prices WHERE product_id=? AND is_active=TRUE', [p.id]);
        for (const w of wholesale) {
          const wp = money(Number(w.price) * multiplier);
          const mappedVariantId = w.variant_id != null ? (variantMap.get(w.variant_id) || null) : null;
          await connection.execute('INSERT INTO wholesale_prices (product_id, variant_id, min_qty, max_qty, price, is_active) VALUES (?,?,?,?,?,TRUE)', [newProductId, mappedVariantId, w.min_qty, w.max_qty, wp]);
        }

        if (clonePhotos) {
          const [photos] = await connection.execute('SELECT filename, path, media_type, is_primary, sort_order, variant_id, `transform` FROM product_photos WHERE product_id=?', [p.id]);
          for (const ph of photos) {
            const newPath = await copyMediaFile(ph.path, 'products');
            const mappedPhotoVariantId = ph.variant_id != null ? (variantMap.get(ph.variant_id) || null) : null;
            await connection.execute(
              'INSERT INTO product_photos (product_id, filename, path, media_type, is_primary, sort_order, variant_id, `transform`) VALUES (?,?,?,?,?,?,?,?)',
              [newProductId, ph.filename, newPath, ph.media_type, ph.is_primary, ph.sort_order, mappedPhotoVariantId, ph.transform]
            );
          }
        }

        if (mainWarehouseId) {
          await connection.execute('INSERT INTO warehouse_stocks (warehouse_id, product_id, variant_id, quantity) VALUES (?,?,NULL,0)', [mainWarehouseId, newProductId]);
        }

        cloned += 1;
      }
    }

    await connection.commit();
    res.status(201).json({ success: true, data: { id: newBranchId, cloned_products: cloned } });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

router.post('/logo', authorize('owner','manager','admin'), logoUpload.single('logo'), async (req, res, next) => {
  try {
    const id = branchId(req);
    if (!req.file) return res.status(400).json({ success: false, message: 'Pilih logo JPG, PNG, atau WebP maksimal 5 MB' });
    await assertValidUpload(req.file);
    const [branches] = await db.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE', [id]);
    if (!branches[0]) {
      await discardUploadedFile(req.file);
      return res.status(404).json({ success: false, message: 'Toko tidak ditemukan' });
    }
    const [previous] = await db.execute('SELECT `value` FROM store_settings WHERE branch_id = ? AND `key` = \'store_logo\' LIMIT 1', [id]);
    const publicPath = await persistUploadedFile(req.file, 'logos');
    await db.execute(
      'INSERT INTO store_settings (branch_id,`key`,`value`) VALUES (?,\'store_logo\',?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`)',
      [id, publicPath]
    );
    const oldPath = previous[0]?.value;
    if (oldPath?.startsWith('/uploads/logos/') && oldPath !== publicPath) {
      if (!(await mediaStillReferenced(oldPath, { branchId: id, key: 'store_logo' }))) await removeMedia(oldPath);
    }
    res.status(201).json({ success: true, data: { store_logo: publicPath } });
  } catch (error) {
    await discardUploadedFile(req.file);
    next(error);
  }
});

router.post('/logo-data', authorize('owner','manager','admin'), async (req, res, next) => {
  try {
    const id = branchId(req);
    // key: store_logo (logo aplikasi), invoice_logo (kepala invoice), atau
    // payment_qris (gambar QRIS statis untuk halaman pembayaran reseller).
    const requested = String(req.body?.key || '').trim();
    const key = ['invoice_logo', 'payment_qris'].includes(requested)
      ? (requested === 'payment_qris' ? 'payment_qris_image' : requested)
      : 'store_logo';
    const file = decodeDataUpload(req.body, { fileSize: 3 * 1024 * 1024, mimeTypes: ['image/jpeg', 'image/png', 'image/webp'] });
    const [branches] = await db.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE', [id]);
    if (!branches[0]) return res.status(404).json({ success: false, message: 'Toko tidak ditemukan' });
    const [previous] = await db.execute('SELECT `value` FROM store_settings WHERE branch_id = ? AND `key` = ? LIMIT 1', [id, key]);
    const publicPath = await persistUploadedFile(file, 'logos');
    await db.execute('INSERT INTO store_settings (branch_id,`key`,`value`) VALUES (?,?,?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`)', [id, key, publicPath]);
    const oldPath = previous[0]?.value;
    if (oldPath?.startsWith('/uploads/logos/') && oldPath !== publicPath) {
      if (!(await mediaStillReferenced(oldPath, { branchId: id, key }))) await removeMedia(oldPath);
    }
    res.status(201).json({ success: true, data: { [key]: publicPath } });
  } catch (error) { next(error); }
});

router.delete('/logo', authorize('owner','manager','admin'), async (req, res, next) => {
  try {
    const id = branchId(req);
    const key = String(req.query.key || req.body?.key || '').trim();
    if (!['invoice_logo', 'payment_qris_image'].includes(key)) {
      return res.status(400).json({ success: false, message: 'Gambar yang dapat dihapus hanya logo invoice dan QRIS' });
    }
    const [previous] = await db.execute(
      'SELECT `value` FROM store_settings WHERE branch_id=? AND `key`=? LIMIT 1',
      [id, key],
    );
    await db.execute('DELETE FROM store_settings WHERE branch_id=? AND `key`=?', [id, key]);
    const oldPath = previous[0]?.value;
    if (oldPath?.startsWith('/uploads/logos/')) {
      if (!(await mediaStillReferenced(oldPath, { branchId: id, key }))) await removeMedia(oldPath);
    }
    res.json({ success: true, data: { key } });
  } catch (error) { next(error); }
});

router.get('/theme', authorize('gudang'), async (req, res, next) => {
  try {
    const id = branchId(req);
    const [branches] = await db.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE', [id]);
    if (!branches[0]) return res.status(404).json({ success: false, message: 'Gudang tidak ditemukan' });
    const [rows] = await db.execute('SELECT `value` FROM store_settings WHERE branch_id=? AND `key`=? LIMIT 1', [id, 'theme']);
    res.json({ success: true, data: { theme: rows[0]?.value || 'green' } });
  } catch (error) { next(error); }
});

router.put('/theme', authorize('gudang'), async (req, res, next) => {
  try {
    const id = branchId(req);
    const { theme } = req.body || {};
    if (!allowedThemes.has(theme)) return res.status(400).json({ success: false, message: 'Tema tidak valid' });
    const [branches] = await db.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE', [id]);
    if (!branches[0]) return res.status(404).json({ success: false, message: 'Gudang tidak ditemukan' });
    await db.execute(
      'INSERT INTO store_settings (branch_id,`key`,`value`) VALUES (?,\'theme\',?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`)',
      [id, theme]
    );
    res.json({ success: true, data: { theme } });
  } catch (error) { next(error); }
});


// ===== Tarif ongkir landing (per cabang) =====
router.get('/shipping-rates', async (req, res, next) => {
  try {
    const id = branchId(req);
    const [rows] = await db.execute(
      'SELECT id, area, cost, cost_per_kg, is_active FROM shipping_rates WHERE branch_id=? ORDER BY area',
      [id]
    );
    res.json({ success: true, data: rows });
  } catch (error) { next(error); }
});

router.post('/shipping-rates', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  try {
    const id = branchId(req);
    const area = String(req.body?.area || '').trim();
    const cost = Math.max(0, Number(req.body?.cost) || 0);
    const costPerKg = Math.max(0, Number(req.body?.cost_per_kg) || 0);
    if (!area) return res.status(400).json({ success: false, message: 'Nama kota/kecamatan wajib diisi' });
    if (cost <= 0 && costPerKg <= 0) return res.status(400).json({ success: false, message: 'Tarif ongkir wajib diisi' });
    await db.execute(
      `INSERT INTO shipping_rates (branch_id, area, cost, cost_per_kg) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE cost=VALUES(cost), cost_per_kg=VALUES(cost_per_kg), is_active=1`,
      [id, area, cost, costPerKg]
    );
    res.status(201).json({ success: true });
  } catch (error) { next(error); }
});

router.delete('/shipping-rates/:id', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  try {
    const id = branchId(req);
    const [result] = await db.execute('DELETE FROM shipping_rates WHERE id=? AND branch_id=?', [req.params.id, id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Tarif tidak ditemukan' });
    res.json({ success: true });
  } catch (error) { next(error); }
});

// ===== Bandingkan & salin setelan antar cabang (owner) =====
const SECRET_KEYS = new Set(['daily_email_api_key', 'daily_email_last_sent_date', 'rajaongkir_api_key']);

function compareBranchIds(query) {
  const sourceId = Number(query.source_id || query.source);
  const targetId = Number(query.target_id || query.target);
  if (!Number.isInteger(sourceId) || !Number.isInteger(targetId) || sourceId <= 0 || targetId <= 0) {
    throw Object.assign(new Error('Cabang sumber dan tujuan wajib dipilih'), { status: 400 });
  }
  if (sourceId === targetId) throw Object.assign(new Error('Cabang sumber dan tujuan tidak boleh sama'), { status: 400 });
  return { sourceId, targetId };
}

async function loadBranchSettings(branchId) {
  const [rows] = await db.execute('SELECT `key`, `value` FROM store_settings WHERE branch_id=?', [branchId]);
  return new Map(rows.map((row) => [row.key, row.value]));
}

router.get('/compare', authorize('owner'), async (req, res, next) => {
  try {
    const { sourceId, targetId } = compareBranchIds(req.query);
    const [branches] = await db.execute('SELECT id,name,type,is_active FROM branches WHERE id IN (?,?)', [sourceId, targetId]);
    const source = branches.find((row) => Number(row.id) === sourceId);
    const target = branches.find((row) => Number(row.id) === targetId);
    if (!source || !target) return res.status(404).json({ success: false, message: 'Cabang tidak ditemukan' });

    const sourceSettings = await loadBranchSettings(sourceId);
    const targetSettings = await loadBranchSettings(targetId);
    const keys = [...new Set([...sourceSettings.keys(), ...targetSettings.keys()])].sort();
    const rows = keys.filter((key) => !SECRET_KEYS.has(key)).map((key) => {
      const from = sourceSettings.get(key);
      const to = targetSettings.get(key);
      return {
        key,
        source: from ?? '',
        target: to ?? '',
        missing: !targetSettings.has(key),
        same: String(from ?? '') === String(to ?? ''),
        identity: profileKeys.has(key),
        editable: allowed.has(key),
      };
    });
    res.json({
      success: true,
      data: {
        source: { id: source.id, name: source.name, type: source.type },
        target: { id: target.id, name: target.name, type: target.type },
        rows,
        different: rows.filter((row) => !row.same).length,
      },
    });
  } catch (error) { next(error); }
});

router.post('/compare/apply', authorize('owner'), async (req, res, next) => {
  try {
    const { sourceId, targetId } = compareBranchIds(req.body);
    const keys = Array.isArray(req.body.keys) ? [...new Set(req.body.keys.map(String))] : [];
    if (!keys.length) return res.status(400).json({ success: false, message: 'Pilih minimal satu setelan untuk disalin' });
    const includeIdentity = req.body.include_identity === true;
    const invalid = keys.filter((key) => !allowed.has(key) || SECRET_KEYS.has(key));
    if (invalid.length) {
      return res.status(400).json({ success: false, message: `Setelan tidak boleh disalin: ${invalid.join(', ')}` });
    }
    const identity = keys.filter((key) => profileKeys.has(key));
    if (identity.length && !includeIdentity) {
      return res.status(400).json({
        success: false,
        message: `Identitas toko tidak ikut tersalin otomatis (${identity.join(', ')}). Ubah lewat Info Toko.`,
      });
    }

    const sourceSettings = await loadBranchSettings(sourceId);
    const copied = [];
    const skipped = [];
    // Media harus direalisasikan ulang (file baru) supaya cabang sumber dan
    // target tidak berbagi satu path yang bisa saling menghapus.
    const mediaKeys = new Set(['store_logo', 'invoice_logo', 'payment_qris_image']);
    for (const key of keys) {
      if (!sourceSettings.has(key)) { skipped.push(key); continue; }
      let value = String(sourceSettings.get(key) ?? '');
      if (mediaKeys.has(key) && value.startsWith('/uploads/')) {
        value = await copyMediaFile(value, 'logos');
      }
      await db.execute(
        'INSERT INTO store_settings (branch_id, `key`, `value`) VALUES (?,?,?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`)',
        [targetId, key, value]
      );
      copied.push(key);
    }
    res.json({ success: true, data: { copied, skipped } });
  } catch (error) { next(error); }
});

router.get('/catalog-sources', authorize('owner'), async (_req, res, next) => {
  try {
    const [rows] = await db.execute('SELECT cs.channel, b.id AS branch_id FROM catalog_sources cs JOIN branches b ON b.id=cs.branch_id AND b.is_active=TRUE');
    const sources = { grosir: null, reseller: null };
    for (const { channel, branch_id } of rows) sources[channel] = branch_id;
    res.json({ success: true, data: sources });
  } catch (error) { next(error); }
});

router.put('/catalog-sources', authorize('owner'), async (req, res, next) => {
  try {
    const { grosir, reseller } = req.body;
    const ids = [grosir, reseller];
    if (ids.some((id) => id !== null && (!Number.isSafeInteger(id) || id <= 0))) {
      return res.status(400).json({ success: false, message: 'Pilih toko aktif atau gunakan sumber bawaan.' });
    }
    const [rows] = await db.execute('SELECT id FROM branches WHERE is_active=TRUE AND id IN (?,?)', ids);
    if (ids.some((id) => id !== null && !rows.some((row) => row.id === id))) {
      return res.status(400).json({ success: false, message: 'Sumber katalog harus toko aktif.' });
    }
    await db.execute(
      `INSERT INTO catalog_sources (channel, branch_id) VALUES ('grosir', ?), ('reseller', ?)
       ON DUPLICATE KEY UPDATE branch_id=VALUES(branch_id)`, ids,
    );
    res.json({ success: true, data: { grosir, reseller } });
  } catch (error) { next(error); }
});

router.get('/product-sync', authorize('owner'), async (_req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT r.id, r.source_branch_id, r.target_branch_id,
              s.name AS source_branch_name, t.name AS target_branch_name,
              r.is_enabled, r.sync_media, r.sync_variants, r.sync_info, r.sync_price, r.sync_create,
              r.last_synced_at, r.updated_at
       FROM product_sync_rules r
       JOIN branches s ON s.id = r.source_branch_id
       JOIN branches t ON t.id = r.target_branch_id
       ORDER BY r.id`,
    );
    res.json({ success: true, data: rows });
  } catch (error) { next(error); }
});

router.put('/product-sync', authorize('owner'), async (req, res, next) => {
  try {
    const sourceBranchId = Number(req.body.source_branch_id);
    const targetBranchId = Number(req.body.target_branch_id);
    if (!Number.isInteger(sourceBranchId) || sourceBranchId < 1 || !Number.isInteger(targetBranchId) || targetBranchId < 1) {
      return res.status(400).json({ success: false, message: 'Cabang sumber dan target wajib dipilih.' });
    }
    if (sourceBranchId === targetBranchId) {
      return res.status(400).json({ success: false, message: 'Cabang sumber dan target tidak boleh sama.' });
    }
    const [branches] = await db.execute(
      'SELECT id FROM branches WHERE is_active = TRUE AND id IN (?, ?)',
      [sourceBranchId, targetBranchId],
    );
    if (branches.length < 2) {
      return res.status(400).json({ success: false, message: 'Cabang sumber dan target harus aktif.' });
    }

    const isEnabled = req.body.is_enabled !== false;
    const syncMedia = req.body.sync_media !== false;
    const syncVariants = req.body.sync_variants !== false;
    const syncInfo = req.body.sync_info !== false;
    const syncPrice = req.body.sync_price === true;
    const syncCreate = req.body.sync_create !== false;

    await db.execute(
      `INSERT INTO product_sync_rules
         (source_branch_id, target_branch_id, is_enabled, sync_media, sync_variants, sync_info, sync_price, sync_create)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         is_enabled = VALUES(is_enabled),
         sync_media = VALUES(sync_media),
         sync_variants = VALUES(sync_variants),
         sync_info = VALUES(sync_info),
         sync_price = VALUES(sync_price),
         sync_create = VALUES(sync_create)`,
      [sourceBranchId, targetBranchId, isEnabled, syncMedia, syncVariants, syncInfo, syncPrice, syncCreate],
    );

    const [rows] = await db.execute(
      `SELECT r.id, r.source_branch_id, r.target_branch_id,
              s.name AS source_branch_name, t.name AS target_branch_name,
              r.is_enabled, r.sync_media, r.sync_variants, r.sync_info, r.sync_price, r.sync_create,
              r.last_synced_at, r.updated_at
       FROM product_sync_rules r
       JOIN branches s ON s.id = r.source_branch_id
       JOIN branches t ON t.id = r.target_branch_id
       WHERE r.source_branch_id = ? AND r.target_branch_id = ?`,
      [sourceBranchId, targetBranchId],
    );
    res.json({ success: true, data: rows[0] });
  } catch (error) { next(error); }
});

router.delete('/product-sync/:id', authorize('owner'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ success: false, message: 'ID aturan tidak valid.' });
    }
    const [result] = await db.execute('DELETE FROM product_sync_rules WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Aturan tidak ditemukan.' });
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/product-sync/run', authorize('owner'), async (req, res, next) => {
  try {
    let sourceBranchId = Number(req.body.source_branch_id);
    let targetBranchId = Number(req.body.target_branch_id);
    let ruleId = req.body.rule_id ? Number(req.body.rule_id) : null;
    let options = {
      sync_media: req.body.sync_media !== false,
      sync_variants: req.body.sync_variants !== false,
      sync_info: req.body.sync_info === true,
      sync_price: req.body.sync_price === true,
      sync_create: req.body.sync_create === true,
    };

    if (ruleId) {
      if (!Number.isInteger(ruleId) || ruleId < 1) {
        return res.status(400).json({ success: false, message: 'ID aturan tidak valid.' });
      }
      const [rules] = await db.execute('SELECT * FROM product_sync_rules WHERE id = ?', [ruleId]);
      if (!rules[0]) return res.status(404).json({ success: false, message: 'Aturan sinkronisasi tidak ditemukan.' });
      sourceBranchId = rules[0].source_branch_id;
      targetBranchId = rules[0].target_branch_id;
      options = {
        sync_media: req.body.sync_media !== undefined ? Boolean(req.body.sync_media) : Boolean(rules[0].sync_media),
        sync_variants: req.body.sync_variants !== undefined ? Boolean(req.body.sync_variants) : Boolean(rules[0].sync_variants),
        sync_info: req.body.sync_info !== undefined ? Boolean(req.body.sync_info) : Boolean(rules[0].sync_info),
        sync_price: req.body.sync_price !== undefined ? Boolean(req.body.sync_price) : Boolean(rules[0].sync_price),
        sync_create: req.body.sync_create !== undefined ? Boolean(req.body.sync_create) : Boolean(rules[0].sync_create),
      };
    }

    if (!Number.isInteger(sourceBranchId) || sourceBranchId < 1 || !Number.isInteger(targetBranchId) || targetBranchId < 1) {
      return res.status(400).json({ success: false, message: 'Cabang sumber dan target wajib dipilih.' });
    }
    if (sourceBranchId === targetBranchId) {
      return res.status(400).json({ success: false, message: 'Cabang sumber dan target tidak boleh sama.' });
    }

    const summary = await runBulkProductSync({
      sourceBranchId,
      targetBranchId,
      options,
      ruleId,
    });
    res.json({ success: true, data: summary });
  } catch (error) { next(error); }
});

router.get('/', async (req, res, next) => {
  try {
    const id = branchId(req);
    const [branchResult, settingsResult] = await Promise.all([
      db.execute('SELECT id,name,address,phone,email,npwp,landing_slug FROM branches WHERE id=? AND is_active=TRUE', [id]),
      db.execute('SELECT `key`,`value` FROM store_settings WHERE branch_id=?', [id]),
    ]);
    const branch = branchResult[0][0];
    if (!branch) return res.status(404).json({ success: false, message: 'Toko tidak ditemukan' });
    // Store identity belongs to branches. Ignore legacy copies in store_settings
    // so an old sample value can never overwrite the saved branch profile.
    const emailKey = settingsResult[0].find((row) => row.key === 'daily_email_api_key');
    const rajaongkirKey = settingsResult[0].find((row) => row.key === 'rajaongkir_api_key');
    const settings = Object.fromEntries(
      settingsResult[0]
        .filter((row) => !profileKeys.has(row.key)
          && row.key !== 'daily_email_api_key'
          && row.key !== 'daily_email_last_sent_date'
          && row.key !== 'rajaongkir_api_key')
        .map((row) => [row.key, row.value])
    );
    res.json({ success: true, data: {
      store_name: branch.name, store_address: branch.address || '', store_phone: branch.phone || '',
      store_email: branch.email || '', store_tax_id: branch.npwp || '',
      daily_email_api_key_set: Boolean(emailKey?.value), rajaongkir_api_key_set: Boolean(rajaongkirKey?.value),
      ...settings,
      landing_slug: branch.landing_slug,
      catalog_min_stock_default: parseCatalogMinStock(settings.catalog_min_available_stock) === null,
      ...readCatalogStockSettings(settings, branch.landing_slug === 'reseller' ? 1 : 4),
      ...readCatalogRules(settings),
    } });
  } catch (error) { next(error); }
});

router.put('/', authorize('owner','manager','admin'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const id = branchId(req);
    const entries = Object.entries(req.body).filter(([key]) => allowed.has(key));
    if (!entries.length) return res.status(400).json({ success: false, message: 'Tidak ada pengaturan valid' });
    if (entries.some(([key]) => dailyEmailKeys.has(key)) && req.user.role !== 'owner') {
      return res.status(403).json({ success: false, message: 'Pengaturan email otomatis hanya dapat diubah owner' });
    }
    const dailyTime = entries.find(([key]) => key === 'daily_email_time')?.[1];
    if (dailyTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(dailyTime))) {
      return res.status(400).json({ success: false, message: 'Waktu email otomatis harus berformat HH:MM' });
    }
    const dailyApiUrl = entries.find(([key]) => key === 'daily_email_api_url')?.[1];
    if (dailyApiUrl !== undefined) {
      try {
        const parsed = new URL(String(dailyApiUrl || DEFAULT_EMAIL_API_URL));
        if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.resend.com' || parsed.pathname !== '/emails' || parsed.search || parsed.hash) throw new Error('invalid');
      } catch {
        return res.status(400).json({ success: false, message: 'API URL email harus endpoint Resend yang aman: https://api.resend.com/emails' });
      }
    }
    const dailyEnabled = String(entries.find(([key]) => key === 'daily_email_enabled')?.[1] || '').toLowerCase() === 'true';
    const dailyTo = String(entries.find(([key]) => key === 'daily_email_to')?.[1] || '').trim();
    const dailyFrom = String(entries.find(([key]) => key === 'daily_email_from')?.[1] || '').trim();
    if (dailyTo && !emailPattern.test(dailyTo)) return res.status(400).json({ success: false, message: 'Email tujuan tidak valid' });
    if (dailyFrom && !senderPattern.test(dailyFrom)) return res.status(400).json({ success: false, message: 'Email pengirim tidak valid' });
    if (dailyEnabled && (!dailyTo || !dailyFrom)) return res.status(400).json({ success: false, message: 'Email tujuan dan pengirim wajib diisi saat laporan diaktifkan' });
    const dailyKeyInput = String(entries.find(([key]) => key === 'daily_email_api_key')?.[1] || '').trim();
    if (dailyEnabled && !dailyKeyInput) {
      const [existingKey] = await db.execute('SELECT `value` FROM store_settings WHERE branch_id=? AND `key`=? LIMIT 1', [id, 'daily_email_api_key']);
      if (!String(existingKey[0]?.value || '').trim()) return res.status(400).json({ success: false, message: 'API key Resend wajib diisi saat laporan diaktifkan' });
    }
    await connection.beginTransaction();
    const profile = Object.fromEntries(entries.filter(([key]) => profileKeys.has(key)));
    if (Object.keys(profile).length) {
      await connection.execute(
        'UPDATE branches SET name=COALESCE(?,name), address=COALESCE(?,address), phone=COALESCE(?,phone), email=COALESCE(?,email), npwp=COALESCE(?,npwp) WHERE id=?',
        [profile.store_name || null, profile.store_address || null, profile.store_phone || null, profile.store_email || null, profile.store_tax_id || null, id],
      );
      await connection.execute(
        'DELETE FROM store_settings WHERE branch_id = ? AND `key` IN (\'store_name\', \'store_address\', \'store_phone\', \'store_email\', \'store_tax_id\')',
        [id]
      );
    }
    for (const [key, value] of entries.filter(([key]) => !profileKeys.has(key))) {
      if (key === 'landing_page_size' && ![12, 24, 48].includes(Number(value))) throw Object.assign(new Error('Produk per halaman landing harus 12, 24, atau 48'), { status: 400 });
      if (key === 'catalog_min_available_stock' && parseCatalogMinStock(value) === null) throw Object.assign(new Error('Batas stok katalog harus bilangan bulat minimal 1 pcs'), { status: 400 });
      if (key === 'catalog_low_stock_mode' && !isCatalogLowStockMode(value)) throw Object.assign(new Error('Pilihan tampilan stok kurang tidak valid'), { status: 400 });
      const validateRule = catalogRuleValidators.get(key);
      if (validateRule && !validateRule(value)) throw Object.assign(new Error(`Nilai setelan katalog tidak valid (${key})`), { status: 400 });
      // API key lama tetap dipakai ketika owner menyimpan pengaturan lain.
      // GET /settings tidak pernah mengembalikan nilai rahasia ini.
      if ((key === 'daily_email_api_key' || key === 'rajaongkir_api_key') && !String(value || '').trim()) continue;
      const stored = key === 'grosir_bank_accounts' ? JSON.stringify(readCatalogRules({ grosir_bank_accounts: value }).grosir_bank_accounts) : String(value);
      await connection.execute('INSERT INTO store_settings (branch_id,`key`,`value`) VALUES (?,?,?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`)', [id, key, stored]);
    }
    await connection.commit();
    res.json({ success: true });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

module.exports = router;
