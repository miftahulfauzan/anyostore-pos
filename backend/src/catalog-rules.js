const DEFAULT_BANK_ACCOUNTS = [
  { bank: 'BCA', number: '0042813603', holder: 'Miftahul Fauzan' },
  { bank: 'MANDIRI', number: '1640000929465', holder: 'Miftahul Fauzan' },
];
const DEFAULT_RESERVATION_HOURS = 72;
const CATALOG_SORT_SQL = new Map([
  ['newest', 'p.created_at DESC'],
  ['price_asc', 'p.price ASC'],
  ['price_desc', 'p.price DESC'],
  ['name', 'p.name ASC'],
]);

function integerInRange(value, max) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= max ? number : null;
}

const readResellerMinOrder = (value) => integerInRange(value, 999) ?? 1;
const readReservationHours = (value) => integerInRange(value, 8760) ?? DEFAULT_RESERVATION_HOURS;

function parseGrosirBankAccounts(value) {
  let rows;
  try { rows = typeof value === 'string' ? JSON.parse(value) : value; } catch { return null; }
  if (!Array.isArray(rows)) return null;
  const result = [];
  for (const row of rows) {
    if (!row || !['bank', 'number', 'holder'].every((key) => typeof row[key] === 'string')) return null;
    const bank = row.bank.trim();
    const number = row.number.trim();
    const holder = row.holder.trim();
    if (!bank || !number || /[\r\n]/.test(`${bank}${number}${holder}`)) return null;
    result.push({ bank, number, holder });
  }
  return result;
}

const catalogRuleValidators = new Map([
  ['grosir_bank_accounts', (value) => parseGrosirBankAccounts(value) !== null],
  ['reseller_min_order_qty', (value) => integerInRange(value, 999) !== null],
  ['reseller_reservation_hours', (value) => integerInRange(value, 8760) !== null],
  ['catalog_default_sort', (value) => CATALOG_SORT_SQL.has(value)],
  ['home_catalog_product_limit', (value) => integerInRange(value, 100) !== null],
  ['home_catalog_prioritize_photos', (value) => ['true', 'false'].includes(String(value))],
]);

function readCatalogRules(settings) {
  return {
    grosir_bank_accounts: parseGrosirBankAccounts(settings.grosir_bank_accounts) ?? DEFAULT_BANK_ACCOUNTS,
    reseller_min_order_qty: readResellerMinOrder(settings.reseller_min_order_qty),
    reseller_reservation_hours: readReservationHours(settings.reseller_reservation_hours),
    catalog_default_sort: CATALOG_SORT_SQL.has(settings.catalog_default_sort) ? settings.catalog_default_sort : 'newest',
    home_catalog_product_limit: integerInRange(settings.home_catalog_product_limit, 100) ?? 4,
    home_catalog_prioritize_photos: String(settings.home_catalog_prioritize_photos) !== 'false',
  };
}

function resellerMinimumShortfall(lines, minimum) {
  const products = new Map();
  for (const { productId, product, quantity } of lines) {
    const previous = products.get(productId);
    products.set(productId, { name: product.name, quantity: (previous?.quantity ?? 0) + quantity });
  }
  return Array.from(products.values()).find(({ quantity }) => quantity < minimum);
}

module.exports = { CATALOG_SORT_SQL, DEFAULT_BANK_ACCOUNTS, DEFAULT_RESERVATION_HOURS, catalogRuleValidators, readCatalogRules, readResellerMinOrder, readReservationHours, resellerMinimumShortfall };
