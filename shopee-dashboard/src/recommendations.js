const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function salesDrop(product) {
  if (!product.ordersPrevious7d) return product.orders7d === 0 ? 1 : 0;
  return clamp((product.ordersPrevious7d - product.orders7d) / product.ordersPrevious7d, 0, 1);
}

function hasWeakTitle(product) {
  return (product.title || '').trim().split(/\s+/).filter(Boolean).length < 4;
}

export function scoreProduct(product) {
  const reasons = [];
  let value = 20;

  if (product.stock <= 0) {
    value += 42;
    reasons.push('Stok habis atau tidak tersedia.');
  } else if (product.stock <= 5) {
    value += 18;
    reasons.push('Stok menipis pada produk yang masih aktif.');
  }

  const drop = salesDrop(product);
  if (drop >= 0.5) {
    value += 28;
    reasons.push(`Order turun ${Math.round(drop * 100)}% dibanding 7 hari sebelumnya.`);
  } else if (product.orders7d === 0) {
    value += 18;
    reasons.push('Belum ada order dalam 7 hari terakhir.');
  }

  if (hasWeakTitle(product)) {
    value += 12;
    reasons.push('Judul terlalu singkat untuk menjelaskan produk dan keyword utama.');
  }

  const topKeyword = [...(product.keywords || [])].sort((a, b) => b.volume - a.volume)[0];
  if (topKeyword && hasWeakTitle(product)) {
    value += 8;
    reasons.push(`Ada keyword potensial: “${topKeyword.keyword}” (${topKeyword.volume.toLocaleString('id-ID')} pencarian).`);
  }

  const normalized = clamp(Math.round(value), 0, 100);
  return {
    value: normalized,
    priority: normalized >= 70 ? 'Tinggi' : normalized >= 45 ? 'Sedang' : 'Rendah',
    reasons: reasons.length ? reasons : ['Performa stabil; pertahankan dan uji variasi kecil.'],
  };
}

export function buildRecommendations(products) {
  return products
    .map((product) => ({ productId: product.id, productName: product.name, ...scoreProduct(product) }))
    .sort((a, b) => b.value - a.value);
}

const GENDER_GROUPS = [
  ['pria', 'cowok', 'laki'],
  ['wanita', 'cewek', 'perempuan'],
];

const GARMENT_GROUPS = [
  ['kaos', 't-shirt', 'tshirt', 'tee'],
  ['kemeja', 'hem'],
  ['celana', 'chino', 'chinos', 'cargo', 'kulot', 'legging'],
  ['rok', 'skirt'],
  ['jaket', 'jacket', 'hoodie', 'sweater', 'cardigan'],
  ['vest', 'rompi'],
  ['dress', 'gamis', 'tunik'],
  ['blouse', 'blus'],
];

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2);
}

function hasConflict(keywordTokens, sourceTokens, groups) {
  for (const group of groups) {
    const kwGroup = groups.find((g) => keywordTokens.some((w) => g.includes(w)));
    const srcGroup = groups.find((g) => sourceTokens.some((w) => g.includes(w)));
    if (kwGroup && srcGroup && kwGroup !== srcGroup) {
      // Only conflict if the keyword's group words are NOT present in the product source
      const kwInSource = kwGroup.some((w) => sourceTokens.includes(w));
      if (!kwInSource) return true;
    }
  }
  return false;
}

function relevant(keyword, product) {
  const source = `${product.productName} ${product.category} ${(product.attributes || []).join(' ')}`.toLowerCase();
  const sourceTokens = tokenize(source);
  const words = tokenize(keyword);
  if (!words.length) return false;
  if (hasConflict(words, sourceTokens, GENDER_GROUPS)) return false;
  if (hasConflict(words, sourceTokens, GARMENT_GROUPS)) return false;
  const matchCount = words.filter((word) => source.includes(word)).length;
  return matchCount >= (words.length >= 3 ? 2 : 1);
}

export function recommendTitles(product) {
  const keywords = (product.keywords || [])
    .filter((item) => relevant(item.keyword, product))
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 3);
  const attributes = (product.attributes || []).join(' ');
  const base = product.productName.trim();
  const baseLower = base.toLowerCase();
  return keywords.map((item, index) => {
    const kwWords = item.keyword.trim().split(/\s+/);
    const extraPrefix = kwWords.filter((w) => !baseLower.includes(w.toLowerCase())).join(' ');
    const combined = extraPrefix ? `${item.keyword} ${attributes} ${base}` : `${base} ${attributes}`;
    return {
      title: combined.replace(/\s+/g, ' ').trim().slice(0, 120),
      keyword: item.keyword,
      volume: item.volume,
      reason: index === 0 ? 'Volume tertinggi yang paling relevan dengan kategori produk.' : 'Alternatif keyword relevan untuk pengujian judul.',
    };
  });
}

export function parseKeywordCsv(csv) {
  return csv
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const [keyword, volume] = line.split(',').map((part) => part?.trim());
      return { keyword, volume: Number(volume) };
    })
    .filter((row) => row.keyword && Number.isFinite(row.volume) && row.volume > 0);
}

export function trendLabel(current, previous) {
  if (current > previous) return 'Naik';
  if (current < previous) return 'Turun';
  return 'Stabil';
}

export function inventoryAlerts(products) {
  return products
    .filter((product) => product.stock <= 5)
    .map((product) => ({
      productId: product.id,
      productName: product.name,
      type: product.stock <= 0 ? 'Stok habis' : 'Stok menipis',
      severity: product.stock <= 0 ? 'Tinggi' : 'Sedang',
    }));
}

export function recommendCampaigns(products) {
  return products
    .filter((product) => product.stock > 0 && product.orders7d >= 5 && product.margin >= 0.25)
    .sort((a, b) => b.orders7d - a.orders7d)
    .map((product) => ({
      productId: product.id,
      productName: product.name,
      reason: 'Penjualan aktif, stok tersedia, dan margin cukup untuk diuji dengan iklan.',
      suggestedBudget: Math.max(15000, Math.round(product.orders7d * 2500)),
    }));
}
