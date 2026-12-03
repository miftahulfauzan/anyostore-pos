function parseCatalogMinStock(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return null;
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

function isCatalogLowStockMode(value) {
  return value === 'hide' || value === 'separate';
}

function readCatalogStockSettings(settings, defaultMinStock = null) {
  return {
    catalog_min_available_stock: parseCatalogMinStock(settings.catalog_min_available_stock) ?? defaultMinStock,
    catalog_low_stock_mode: isCatalogLowStockMode(settings.catalog_low_stock_mode) ? settings.catalog_low_stock_mode : 'hide',
  };
}

module.exports = { parseCatalogMinStock, isCatalogLowStockMode, readCatalogStockSettings };
