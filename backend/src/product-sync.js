const db = require('./db');
const { copyMediaFile, removeMedia } = require('./media-storage');
const { copyAdditionalCategories } = require('./product-categories');
const { normalizeTransferSku, makeTargetSku } = require('./transfer-sku');
const { selectCanonicalProductByName } = require('./transfer-rules');

const BULK_BATCH_SIZE = 25;

function variantKey(variant) {
  const color = String(variant?.color || '').trim().toLowerCase();
  const size = String(variant?.size || '').trim().toLowerCase();
  return `${color}|${size}`;
}

function matchTargetProduct(sourceProduct, targetProducts) {
  const list = Array.isArray(targetProducts) ? targetProducts : [];
  const sourceSkuKey = normalizeTransferSku(sourceProduct?.sku);
  if (sourceSkuKey) {
    const skuMatches = list.filter((item) => normalizeTransferSku(item?.sku) === sourceSkuKey);
    if (skuMatches.length === 1) {
      return { target: skuMatches[0], matchedBy: 'sku' };
    }
    if (skuMatches.length > 1) {
      const byName = selectCanonicalProductByName(skuMatches, sourceProduct?.name);
      return { target: byName.product || skuMatches[0], matchedBy: 'sku+name' };
    }
  }
  const nameMatch = selectCanonicalProductByName(list, sourceProduct?.name);
  if (nameMatch.product) {
    return { target: nameMatch.product, matchedBy: 'name' };
  }
  return { target: null, matchedBy: null };
}

async function generateUniqueTargetSku(connection, targetBranchId, sourceSku) {
  const base = makeTargetSku(targetBranchId, sourceSku);
  if (!base) return null;
  let candidate = base;
  for (let suffix = 2; suffix <= 20; suffix += 1) {
    const [dup] = await connection.execute('SELECT id FROM products WHERE sku = ? LIMIT 1', [candidate]);
    if (!dup[0]) return candidate;
    candidate = `${base}-${suffix}`.slice(0, 50);
  }
  return null;
}

async function cleanupOrphanMediaPaths(executor, paths, removeFile = removeMedia) {
  const unique = [...new Set((paths || []).filter(Boolean))];
  for (const mediaPath of unique) {
    try {
      const [ref] = await executor.execute('SELECT COUNT(*) AS cnt FROM product_photos WHERE path = ?', [mediaPath]);
      if (Number(ref[0]?.cnt || 0) === 0) {
        await removeFile(mediaPath);
      }
    } catch (error) {
      console.error('[product-sync] cleanup orphan media failed:', mediaPath, error.message);
    }
  }
}

async function syncProductMedia({
  connection,
  sourceProductId,
  targetProductId,
  sourceVariantId = null,
  targetVariantId = null,
  allowEmpty = false,
  copyFile = copyMediaFile,
}) {
  const [sourceMedia] = sourceVariantId === null
    ? await connection.execute(
      `SELECT filename, path, media_type, is_primary, sort_order, \`transform\`
       FROM product_photos
       WHERE product_id = ? AND variant_id IS NULL
       ORDER BY media_type, is_primary DESC, sort_order, id`,
      [sourceProductId],
    )
    : await connection.execute(
      `SELECT filename, path, media_type, is_primary, sort_order, \`transform\`
       FROM product_photos
       WHERE product_id = ? AND variant_id = ?
       ORDER BY id`,
      [sourceProductId, sourceVariantId],
    );

  if (!sourceMedia.length && !allowEmpty) {
    return { copied: 0, oldPaths: [], newPaths: [] };
  }

  const [oldTargetMedia] = targetVariantId === null
    ? await connection.execute(
      'SELECT id, path FROM product_photos WHERE product_id = ? AND variant_id IS NULL',
      [targetProductId],
    )
    : await connection.execute(
      'SELECT id, path FROM product_photos WHERE product_id = ? AND variant_id = ?',
      [targetProductId, targetVariantId],
    );

  const newPaths = [];
  let copied = 0;

  for (const media of sourceMedia) {
    if (!media.path) continue;
    const newPath = await copyFile(media.path, 'products');
    if (!newPath) continue;
    if (newPath !== media.path) newPaths.push(newPath);
    await connection.execute(
      `INSERT INTO product_photos (product_id, variant_id, filename, path, media_type, is_primary, sort_order, \`transform\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        targetProductId,
        targetVariantId,
        media.filename,
        newPath,
        media.media_type || 'image',
        Boolean(media.is_primary),
        Number(media.sort_order || 0),
        media.transform ?? null,
      ],
    );
    copied += 1;
  }

  if (oldTargetMedia.length) {
    const oldIds = oldTargetMedia.map((row) => row.id);
    const marks = oldIds.map(() => '?').join(',');
    await connection.execute(`DELETE FROM product_photos WHERE id IN (${marks})`, oldIds);
  }

  return {
    copied,
    oldPaths: oldTargetMedia.map((row) => row.path).filter(Boolean),
    newPaths,
  };
}

async function syncVariantsAndPhotos({
  connection,
  sourceProductId,
  targetProductId,
  syncMedia = true,
  allowEmptyMedia = false,
  copyFile = copyMediaFile,
}) {
  const [sourceVariants] = await connection.execute(
    'SELECT id, size, color, sku, barcode FROM product_variants WHERE product_id = ? AND is_active = TRUE ORDER BY id',
    [sourceProductId],
  );
  const [targetVariants] = await connection.execute(
    'SELECT id, size, color, sku, barcode, stock, is_active FROM product_variants WHERE product_id = ? ORDER BY is_active DESC, id',
    [targetProductId],
  );

  const availableByKey = new Map();
  for (const tv of targetVariants) {
    const key = variantKey(tv);
    if (!availableByKey.has(key)) availableByKey.set(key, []);
    availableByKey.get(key).push(tv);
  }

  const matchedTargetIds = new Set();
  const oldPaths = [];
  const newPaths = [];
  let filesCopied = 0;
  let variantsSynced = 0;

  for (const sv of sourceVariants) {
    const key = variantKey(sv);
    const bucket = availableByKey.get(key) || [];
    const matched = bucket.shift() || null;
    let targetVariantId;

    if (matched) {
      await connection.execute(
        'UPDATE product_variants SET size = ?, color = ?, barcode = ?, price = NULL, is_active = TRUE WHERE id = ?',
        [sv.size || null, sv.color || null, sv.barcode || null, matched.id],
      );
      targetVariantId = matched.id;
    } else {
      const [ins] = await connection.execute(
        'INSERT INTO product_variants (product_id, size, color, sku, barcode, stock, price, is_active) VALUES (?, ?, ?, NULL, ?, 0, NULL, TRUE)',
        [targetProductId, sv.size || null, sv.color || null, sv.barcode || null],
      );
      targetVariantId = ins.insertId;
    }

    matchedTargetIds.add(targetVariantId);
    variantsSynced += 1;

    if (syncMedia) {
      const mediaResult = await syncProductMedia({
        connection,
        sourceProductId,
        targetProductId,
        sourceVariantId: sv.id,
        targetVariantId,
        allowEmpty: allowEmptyMedia,
        copyFile,
      });
      filesCopied += mediaResult.copied;
      oldPaths.push(...mediaResult.oldPaths);
      newPaths.push(...mediaResult.newPaths);
    }
  }

  for (const tv of targetVariants) {
    if (matchedTargetIds.has(tv.id) || !tv.is_active) continue;
    await connection.execute(
      'UPDATE product_variants SET is_active = FALSE WHERE id = ? AND stock = 0',
      [tv.id],
    );
    if (syncMedia) {
      const [stalePhotos] = await connection.execute(
        'SELECT id, path FROM product_photos WHERE product_id = ? AND variant_id = ?',
        [targetProductId, tv.id],
      );
      if (stalePhotos.length) {
        const ids = stalePhotos.map((row) => row.id);
        await connection.execute(
          `DELETE FROM product_photos WHERE id IN (${ids.map(() => '?').join(',')})`,
          ids,
        );
        oldPaths.push(...stalePhotos.map((row) => row.path).filter(Boolean));
      }
    }
  }

  return { variantsSynced, filesCopied, oldPaths, newPaths };
}

async function syncSingleProduct({
  connection,
  sourceProduct,
  targetBranchId,
  targetProducts,
  options = {},
  copyFile = copyMediaFile,
}) {
  const {
    sync_media: syncMedia = true,
    sync_variants: syncVariants = true,
    sync_info: syncInfo = true,
    sync_price: syncPrice = false,
    sync_create: syncCreate = true,
    allowEmptyMedia = false,
  } = options;

  const { target } = matchTargetProduct(sourceProduct, targetProducts);
  const oldPaths = [];
  const newPaths = [];
  let filesCopied = 0;
  let variantsSynced = 0;
  let status = 'updated';
  let targetProductId = target?.id || null;

  if (!targetProductId) {
    if (!syncCreate) {
      return { status: 'skipped_no_target', targetProductId: null, filesCopied: 0, variantsSynced: 0, oldPaths, newPaths };
    }
    const newSku = await generateUniqueTargetSku(connection, targetBranchId, sourceProduct.sku);
    const [ins] = await connection.execute(
      `INSERT INTO products (branch_id, category_id, name, description, sku, barcode, price, cost, stock, min_stock, gender, weight_gram, tiktok_url, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, TRUE)`,
      [
        targetBranchId,
        sourceProduct.category_id,
        sourceProduct.name,
        sourceProduct.description || null,
        newSku,
        sourceProduct.barcode || null,
        Number(sourceProduct.price || 0),
        Number(sourceProduct.cost || 0),
        Number(sourceProduct.min_stock || 0),
        sourceProduct.gender || 'unisex',
        Math.max(0, Number(sourceProduct.weight_gram || 0)),
        sourceProduct.tiktok_url || null,
      ],
    );
    targetProductId = ins.insertId;
    status = 'created';
    await copyAdditionalCategories(connection, sourceProduct.id, targetProductId);

    const [wholesale] = await connection.execute(
      'SELECT min_qty, max_qty, price FROM wholesale_prices WHERE product_id = ? AND is_active = TRUE AND variant_id IS NULL',
      [sourceProduct.id],
    );
    for (const tier of wholesale) {
      await connection.execute(
        'INSERT INTO wholesale_prices (product_id, min_qty, max_qty, price) VALUES (?, ?, ?, ?)',
        [targetProductId, tier.min_qty, tier.max_qty, tier.price],
      );
    }

    if (Array.isArray(targetProducts)) {
      targetProducts.push({ id: targetProductId, name: sourceProduct.name, sku: newSku });
    }
  } else {
    if (syncInfo) {
      await connection.execute(
        `UPDATE products
         SET category_id = ?, name = ?, description = ?, min_stock = ?, gender = ?, weight_gram = ?, tiktok_url = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND branch_id = ?`,
        [
          sourceProduct.category_id,
          sourceProduct.name,
          sourceProduct.description || null,
          Number(sourceProduct.min_stock || 0),
          sourceProduct.gender || 'unisex',
          Math.max(0, Number(sourceProduct.weight_gram || 0)),
          sourceProduct.tiktok_url || null,
          targetProductId,
          targetBranchId,
        ],
      );
      await connection.execute('DELETE FROM product_additional_categories WHERE product_id = ?', [targetProductId]);
      await copyAdditionalCategories(connection, sourceProduct.id, targetProductId);
    }

    if (syncPrice) {
      await connection.execute(
        'UPDATE products SET price = ?, cost = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND branch_id = ?',
        [Number(sourceProduct.price || 0), Number(sourceProduct.cost || 0), targetProductId, targetBranchId],
      );
      await connection.execute('UPDATE wholesale_prices SET is_active = FALSE WHERE product_id = ?', [targetProductId]);
      const [wholesale] = await connection.execute(
        'SELECT min_qty, max_qty, price FROM wholesale_prices WHERE product_id = ? AND is_active = TRUE AND variant_id IS NULL',
        [sourceProduct.id],
      );
      for (const tier of wholesale) {
        await connection.execute(
          'INSERT INTO wholesale_prices (product_id, min_qty, max_qty, price) VALUES (?, ?, ?, ?)',
          [targetProductId, tier.min_qty, tier.max_qty, tier.price],
        );
      }
    }
  }

  if (syncMedia) {
    const mediaResult = await syncProductMedia({
      connection,
      sourceProductId: sourceProduct.id,
      targetProductId,
      sourceVariantId: null,
      targetVariantId: null,
      allowEmpty: allowEmptyMedia,
      copyFile,
    });
    filesCopied += mediaResult.copied;
    oldPaths.push(...mediaResult.oldPaths);
    newPaths.push(...mediaResult.newPaths);
  }

  if (syncVariants) {
    const varResult = await syncVariantsAndPhotos({
      connection,
      sourceProductId: sourceProduct.id,
      targetProductId,
      syncMedia: Boolean(syncMedia),
      allowEmptyMedia,
      copyFile,
    });
    variantsSynced += varResult.variantsSynced;
    filesCopied += varResult.filesCopied;
    oldPaths.push(...varResult.oldPaths);
    newPaths.push(...varResult.newPaths);
  }

  return { status, targetProductId, filesCopied, variantsSynced, oldPaths, newPaths };
}

async function loadEnabledRulesForSource(executor, sourceBranchId) {
  const [rows] = await executor.execute(
    `SELECT r.id, r.source_branch_id, r.target_branch_id, r.is_enabled,
            r.sync_media, r.sync_variants, r.sync_info, r.sync_price, r.sync_create
     FROM product_sync_rules r
     JOIN branches t ON t.id = r.target_branch_id AND t.is_active = TRUE
     WHERE r.source_branch_id = ? AND r.is_enabled = TRUE`,
    [sourceBranchId],
  );
  return rows;
}

async function syncProductsAfterChange({
  sourceProductId,
  sourceBranchId,
  scope = 'all',
  allowEmptyMedia = false,
  pool = db,
  copyFile = copyMediaFile,
  removeFile = removeMedia,
}) {
  let rules;
  try {
    rules = await loadEnabledRulesForSource(pool, sourceBranchId);
  } catch (error) {
    // Jika tabel belum ada (mis. test lama tanpa migrasi), abaikan diam-diam.
    if (error?.code === 'ER_NO_SUCH_TABLE') return [];
    console.error('[product-sync] load rules failed:', error.message);
    return [];
  }
  if (!rules.length) return [];

  const [sourceRows] = await pool.execute(
    `SELECT id, branch_id, category_id, name, description, sku, barcode, price, cost, min_stock, gender, weight_gram, tiktok_url
     FROM products WHERE id = ? AND branch_id = ? AND is_active = TRUE`,
    [sourceProductId, sourceBranchId],
  );
  const sourceProduct = sourceRows[0];
  if (!sourceProduct) return [];

  const results = [];
  for (const rule of rules) {
    const options = {
      sync_media: Boolean(rule.sync_media) && (scope === 'all' || scope === 'media' || scope === 'variant_photo' || scope === 'create'),
      sync_variants: (Boolean(rule.sync_variants) && (scope === 'all' || scope === 'update' || scope === 'create'))
        || (scope === 'variant_photo' && Boolean(rule.sync_media)),
      sync_info: Boolean(rule.sync_info) && (scope === 'all' || scope === 'update' || scope === 'create'),
      sync_price: Boolean(rule.sync_price) && (scope === 'all' || scope === 'update' || scope === 'create'),
      sync_create: Boolean(rule.sync_create),
      allowEmptyMedia,
    };

    if (!options.sync_media && !options.sync_variants && !options.sync_info && !options.sync_price) {
      continue;
    }

    const connection = await pool.getConnection();
    let newPaths = [];
    let oldPaths = [];
    try {
      await connection.beginTransaction();
      const [targetProducts] = await connection.execute(
        'SELECT id, name, sku FROM products WHERE branch_id = ? AND is_active = TRUE FOR UPDATE',
        [rule.target_branch_id],
      );
      const result = await syncSingleProduct({
        connection,
        sourceProduct,
        targetBranchId: rule.target_branch_id,
        targetProducts,
        options,
        copyFile,
      });
      newPaths = result.newPaths;
      oldPaths = result.oldPaths;
      await connection.execute('UPDATE product_sync_rules SET last_synced_at = NOW() WHERE id = ?', [rule.id]);
      await connection.commit();
      results.push({ rule_id: rule.id, target_branch_id: rule.target_branch_id, ...result });
      await cleanupOrphanMediaPaths(pool, oldPaths, removeFile);
    } catch (error) {
      await connection.rollback().catch(() => {});
      await cleanupOrphanMediaPaths(pool, newPaths, removeFile);
      console.error('[product-sync] auto-sync failed:', {
        ruleId: rule.id,
        sourceProductId,
        targetBranchId: rule.target_branch_id,
        error: error.message,
      });
    } finally {
      connection.release();
    }
  }
  return results;
}

async function runBulkProductSync({
  sourceBranchId,
  targetBranchId,
  options = {},
  ruleId = null,
  pool = db,
  copyFile = copyMediaFile,
  removeFile = removeMedia,
  batchSize = BULK_BATCH_SIZE,
}) {
  const [sourceProducts] = await pool.execute(
    `SELECT id, branch_id, category_id, name, description, sku, barcode, price, cost, min_stock, gender, weight_gram, tiktok_url
     FROM products WHERE branch_id = ? AND is_active = TRUE ORDER BY id`,
    [sourceBranchId],
  );

  const summary = {
    total_source: sourceProducts.length,
    updated: 0,
    created: 0,
    skipped_no_target: 0,
    files_copied: 0,
    variants_synced: 0,
    errors: [],
  };

  const [targetProducts] = await pool.execute(
    'SELECT id, name, sku FROM products WHERE branch_id = ? AND is_active = TRUE ORDER BY id',
    [targetBranchId],
  );

  for (let start = 0; start < sourceProducts.length; start += batchSize) {
    const batch = sourceProducts.slice(start, start + batchSize);
    const connection = await pool.getConnection();
    const batchOldPaths = [];
    const batchNewPaths = [];
    try {
      await connection.beginTransaction();
      for (const sourceProduct of batch) {
        const result = await syncSingleProduct({
          connection,
          sourceProduct,
          targetBranchId,
          targetProducts,
          options,
          copyFile,
        });
        if (result.status === 'created') summary.created += 1;
        else if (result.status === 'updated') summary.updated += 1;
        else summary.skipped_no_target += 1;
        summary.files_copied += result.filesCopied;
        summary.variants_synced += result.variantsSynced;
        batchOldPaths.push(...result.oldPaths);
        batchNewPaths.push(...result.newPaths);
      }
      await connection.commit();
      await cleanupOrphanMediaPaths(pool, batchOldPaths, removeFile);
    } catch (error) {
      await connection.rollback().catch(() => {});
      await cleanupOrphanMediaPaths(pool, batchNewPaths, removeFile);
      summary.errors.push(`Batch ${start + 1}-${start + batch.length}: ${error.message}`);
    } finally {
      connection.release();
    }
  }

  if (ruleId) {
    await pool.execute('UPDATE product_sync_rules SET last_synced_at = NOW() WHERE id = ?', [ruleId]).catch(() => {});
  }

  return summary;
}

module.exports = {
  variantKey,
  matchTargetProduct,
  syncProductMedia,
  syncVariantsAndPhotos,
  syncSingleProduct,
  syncProductsAfterChange,
  runBulkProductSync,
};
