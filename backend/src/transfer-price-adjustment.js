const { money } = require('./money');

const BLOK_B_PRICE_DIFFERENCE = 45_000;

function priceGroup({ branch_name: name, branch_type: type }) {
  if (type === 'gudang') return 'baseline';
  if (type !== 'toko') return null;
  if (/\bblok\s+b\b/i.test(name)) return 'blok_b';
  return /basik/i.test(name) ? 'baseline' : null;
}

function transferPriceDelta(source, target) {
  const from = priceGroup(source);
  const to = priceGroup(target);
  if (from === 'baseline' && to === 'blok_b') return BLOK_B_PRICE_DIFFERENCE;
  if (from === 'blok_b' && to === 'baseline') return -BLOK_B_PRICE_DIFFERENCE;
  return 0;
}

function adjustCopiedPrice(price, delta) {
  return delta ? money(Math.max(0, Number(price) + delta)) : price;
}

module.exports = { transferPriceDelta, adjustCopiedPrice };
