function categoryIdsFromBody({ category_id, category_ids }) {
  const values = category_ids === undefined ? [category_id] : category_ids;
  if (!Array.isArray(values) || !values.length) return null;
  const ids = values.map((value) => typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN);
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1)) return null;
  return [...new Set(ids)];
}

function categoryIdsFromQuery(value) {
  return [...new Set(String(value || '').split(',')
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isSafeInteger(id) && id > 0))];
}

async function validateProductCategories(connection, ids) {
  const [categories] = await connection.execute(
    `SELECT id FROM categories WHERE id IN (${ids.map(() => '?').join(',')}) AND is_active = TRUE FOR SHARE`,
    ids,
  );
  if (categories.length !== ids.length) {
    throw Object.assign(new Error('Kategori tidak ditemukan atau sudah tidak aktif'), { status: 400 });
  }
}

async function insertAdditionalCategories(connection, productId, ids) {
  if (!ids.length) return;
  await connection.execute(
    `INSERT INTO product_additional_categories (product_id, category_id) VALUES ${ids.map(() => '(?, ?)').join(', ')}`,
    ids.flatMap((id) => [productId, id]),
  );
}

async function replaceAdditionalCategories(connection, productId, ids) {
  await connection.execute('DELETE FROM product_additional_categories WHERE product_id = ?', [productId]);
  await insertAdditionalCategories(connection, productId, ids);
}

async function removeAdditionalCategory(connection, productId, categoryId) {
  await connection.execute('DELETE FROM product_additional_categories WHERE product_id = ? AND category_id = ?', [productId, categoryId]);
}

async function copyAdditionalCategories(connection, sourceId, destinationId) {
  await connection.execute(
    `INSERT INTO product_additional_categories (product_id, category_id)
     SELECT ?, pc.category_id FROM product_additional_categories pc
     JOIN categories c ON c.id = pc.category_id AND c.is_active = TRUE WHERE pc.product_id = ?`,
    [destinationId, sourceId],
  );
}

function productCategoryFilter(ids, params) {
  const placeholders = ids.map(() => '?').join(',');
  params.push(...ids, ...ids);
  return `(p.category_id IN (${placeholders}) OR EXISTS (
    SELECT 1 FROM product_additional_categories pc JOIN categories ac ON ac.id = pc.category_id AND ac.is_active = TRUE
    WHERE pc.product_id = p.id AND pc.category_id IN (${placeholders})
  ))`;
}

const additionalCategoriesSql = `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id', ac.id, 'name', ac.name))
  FROM product_additional_categories pc JOIN categories ac ON ac.id = pc.category_id
  WHERE pc.product_id = p.id AND ac.is_active = TRUE) AS additional_categories`;

function formatProductCategories({ additional_categories: additional, ...product }) {
  const categories = product.category_id == null ? [] : [{ id: product.category_id, name: product.category_name }];
  const extra = typeof additional === 'string' ? JSON.parse(additional) : additional;
  if (Array.isArray(extra)) {
    categories.push(...extra.filter(({ id }) => id !== product.category_id).sort((a, b) => a.id - b.id));
  }
  return { ...product, categories, category_ids: categories.map(({ id }) => id) };
}

module.exports = {
  categoryIdsFromBody, categoryIdsFromQuery, validateProductCategories, insertAdditionalCategories, replaceAdditionalCategories, removeAdditionalCategory,
  copyAdditionalCategories, productCategoryFilter, additionalCategoriesSql, formatProductCategories,
};
