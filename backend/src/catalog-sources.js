async function findCatalogOverride(connection, channel) {
  const [rows] = await connection.execute(
    `SELECT b.id, b.name, b.address, b.phone, b.landing_slug
       FROM catalog_sources cs JOIN branches b ON b.id = cs.branch_id AND b.is_active = TRUE
      WHERE cs.channel = ?`,
    [channel],
  );
  return rows[0] || null;
}

async function resolveDefaultGrosirBranch(connection) {
  const [gudang] = await connection.execute("SELECT id FROM branches WHERE LOWER(TRIM(name)) = 'gudang utama' AND is_active=TRUE ORDER BY id LIMIT 1");
  if (gudang[0]) return gudang[0];
  const [similar] = await connection.execute("SELECT id FROM branches WHERE name LIKE '%gudang%utama%' AND is_active=TRUE ORDER BY id LIMIT 1");
  if (similar[0]) return similar[0];
  const [first] = await connection.execute('SELECT id FROM branches WHERE is_active=TRUE ORDER BY id LIMIT 1');
  return first[0] || null;
}

async function resolveGrosirBranch(connection) {
  return await findCatalogOverride(connection, 'grosir') || await resolveDefaultGrosirBranch(connection);
}

async function resolveDefaultResellerBranch(connection) {
  const [rows] = await connection.execute(
    "SELECT id, name, address, phone, landing_slug FROM branches WHERE is_active=TRUE AND landing_slug='reseller' ORDER BY id LIMIT 1",
  );
  return rows[0] || null;
}

module.exports = { findCatalogOverride, resolveDefaultGrosirBranch, resolveGrosirBranch, resolveDefaultResellerBranch };
