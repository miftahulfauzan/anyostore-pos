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

export function buildStoreAudit({ products = [], finance = {}, orderSummary = {} } = {}) {
  const issues = [];
  const totalProducts = products.length;
  const emptyStock = products.filter((p) => Number(p.stock || 0) <= 0);
  const lowStock = products.filter((p) => Number(p.stock || 0) > 0 && Number(p.stock || 0) <= 5);
  const oversellRisk = products.filter((p) => p.posStock !== null && p.posStock !== undefined && Number(p.stock || 0) > Number(p.posStock));
  const missingHpp = products.filter((p) => Number(p.hppUnit || 0) <= 0);
  const activeMissingHpp = missingHpp.filter((p) => Number(p.orders7d || 0) > 0);
  const weakTitles = products.filter((p) => hasWeakTitle(p));
  const slowMoving = products.filter((p) => Number(p.stock || 0) >= 5 && Number(p.orders7d || 0) === 0);
  const dropping = products.filter((p) => Number(p.ordersPrevious7d || 0) > 0 && salesDrop(p) >= 0.5);
  const noPosLink = products.filter((p) => p.posStock === null || p.posStock === undefined);

  let score = 100;
  const penalize = (amount) => { score = Math.max(0, score - amount); };

  if (emptyStock.length > 0) {
    const ratio = totalProducts > 0 ? emptyStock.length / totalProducts : 0;
    const isCritical = ratio >= 0.25 || emptyStock.length >= 10;
    penalize(isCritical ? 22 : 12);
    issues.push({
      code: 'empty_stock',
      severity: isCritical ? 'Tinggi' : 'Sedang',
      area: 'Stok',
      title: `${emptyStock.length} produk stok kosong`,
      detail: totalProducts > 0 ? `${Math.round(ratio * 100)}% dari ${totalProducts} listing tidak bisa dibeli.` : 'Periksa stok produk.',
      action: 'Segera restock dari POS atau cek sinkronisasi stok varian di Shopee Seller Centre.',
    });
  }

  if (oversellRisk.length > 0) {
    penalize(15);
    issues.push({
      code: 'oversell_risk',
      severity: 'Tinggi',
      area: 'Stok POS',
      title: `${oversellRisk.length} produk rawan oversell`,
      detail: 'Stok Shopee lebih besar daripada stok gudang POS.',
      action: 'Turunkan stok Shopee agar sesuai stok fisik di POS untuk hindari pembatalan otomatis.',
    });
  }

  if (Number(orderSummary.urgentShip || 0) > 0) {
    penalize(12);
    issues.push({
      code: 'urgent_ship',
      severity: 'Tinggi',
      area: 'Operasional',
      title: `${orderSummary.urgentShip} pesanan mendesak kirim (<24 jam)`,
      detail: 'Berisiko terlambat kirim dan terkena poin penalti Shopee.',
      action: 'Prioritaskan proses pickup/kirim hari ini dari menu Pesanan & Retur.',
    });
  }

  if (Number(orderSummary.toReturn || 0) > 0) {
    penalize(8);
    issues.push({
      code: 'returns',
      severity: 'Sedang',
      area: 'Retur',
      title: `${orderSummary.toReturn} pesanan dalam status retur`,
      detail: 'Retur menekan margin dan memengaruhi performa toko.',
      action: 'Cek alasan retur (ukuran/warna/foto) dan perjelas deskripsi atau size chart produk.',
    });
  }

  if (activeMissingHpp.length > 0 || (totalProducts > 0 && missingHpp.length === totalProducts)) {
    penalize(15);
    issues.push({
      code: 'missing_hpp',
      severity: 'Tinggi',
      area: 'Keuangan',
      title: activeMissingHpp.length > 0 ? `${activeMissingHpp.length} produk terjual belum punya HPP` : 'HPP produk belum terisi',
      detail: 'Laba bersih dan margin terlihat terlalu tinggi karena modal barang belum dihitung.',
      action: 'Isi atau import CSV HPP di menu Produk & HPP agar laba bersih akurat.',
    });
  }

  if (Number(finance.escrowMissingCount || 0) > 0) {
    penalize(8);
    issues.push({
      code: 'escrow_incomplete',
      severity: 'Sedang',
      area: 'Keuangan',
      title: `${finance.escrowMissingCount} pesanan belum punya detail escrow final`,
      detail: 'Potongan Shopee untuk pesanan tersebut masih estimasi Rp0.',
      action: 'Klik Perbarui analisis nanti setelah pesanan terproses di Shopee.',
    });
  }

  if (String(finance.adsStatus || '').startsWith('Boncos')) {
    penalize(16);
    issues.push({
      code: 'ads_boncos',
      severity: 'Tinggi',
      area: 'Iklan',
      title: `Iklan boncos (ROAS ${finance.roas || 0}x < BEP ${finance.bepRoas || 0}x)`,
      detail: `Biaya iklan ${Math.round(Number(finance.adSpend || 0)).toLocaleString('id-ID')} melebihi titik impas margin.`,
      action: `Turunkan bid atau jeda kampanye dengan ROAS di bawah ${finance.bepRoas || 0}x.`,
    });
  } else if (Number(finance.adSpend || 0) <= 0) {
    penalize(6);
    issues.push({
      code: 'ads_missing',
      severity: 'Rendah',
      area: 'Iklan',
      title: 'Data biaya iklan periode ini belum tersedia',
      detail: 'Laba bersih belum dikurangi biaya iklan Shopee Ads.',
      action: 'Tarik dari Shopee Ads atau import CSV di menu Iklan & ROAS.',
    });
  }

  if (Number(finance.opexTotal || 0) <= 0) {
    penalize(5);
    issues.push({
      code: 'opex_missing',
      severity: 'Rendah',
      area: 'Keuangan',
      title: 'Biaya operasional & packing belum diatur',
      detail: 'Biaya lakban, plastik, dan operasional harian belum memotong laba bersih.',
      action: 'Atur biaya tetap/hari dan packing/order di menu Keuangan & Laba.',
    });
  }

  if (lowStock.length > 0) {
    penalize(6);
    issues.push({
      code: 'low_stock',
      severity: 'Sedang',
      area: 'Stok',
      title: `${lowStock.length} produk stok menipis (1–5 pcs)`,
      detail: 'Berisiko segera habis dan memutus momentum penjualan.',
      action: 'Siapkan restock atau prioritaskan produksi ulang untuk SKU terlaris.',
    });
  }

  if (dropping.length > 0) {
    penalize(8);
    issues.push({
      code: 'sales_drop',
      severity: 'Sedang',
      area: 'Penjualan',
      title: `${dropping.length} produk ordernya turun ≥50%`,
      detail: 'Performa menurun dibanding periode sebelumnya.',
      action: 'Cek ulang harga, foto utama, stok varian favorit, dan judul di AI Listing Lab.',
    });
  }

  if (slowMoving.length > 0) {
    penalize(5);
    issues.push({
      code: 'slow_moving',
      severity: 'Rendah',
      area: 'Katalog',
      title: `${slowMoving.length} produk slow-moving (stok ≥5, 0 order)`,
      detail: 'Stok mengendap dan belum menghasilkan konversi pada periode ini.',
      action: 'Uji promo bundling, voucher toko, atau perbarui judul dengan keyword teratas.',
    });
  }

  if (weakTitles.length > 0) {
    penalize(5);
    issues.push({
      code: 'weak_titles',
      severity: 'Rendah',
      area: 'SEO',
      title: `${weakTitles.length} judul produk terlalu singkat (<4 kata)`,
      detail: 'Judul singkat sulit muncul di pencarian Shopee.',
      action: 'Lengkapi judul dengan jenis produk, bahan, model, dan keyword utama.',
    });
  }

  if (totalProducts > 0 && noPosLink.length === totalProducts) {
    penalize(5);
    issues.push({
      code: 'pos_unsynced',
      severity: 'Rendah',
      area: 'Stok POS',
      title: 'Stok POS belum tersinkron',
      detail: 'Sistem belum bisa mendeteksi risiko oversell antara Shopee dan gudang.',
      action: 'Klik Sinkron POS di sidebar kiri agar selisih stok otomatis terpantau.',
    });
  }

  const severityRank = { Tinggi: 0, Sedang: 1, Rendah: 2 };
  issues.sort((a, b) => (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3));

  const grade = score >= 80 ? 'Baik' : score >= 55 ? 'Perlu Perbaikan' : 'Kritis';
  return {
    score,
    grade,
    issues,
    quickWins: issues.slice(0, 3).map((item) => item.action),
    stats: {
      totalProducts,
      emptyStockCount: emptyStock.length,
      lowStockCount: lowStock.length,
      oversellRiskCount: oversellRisk.length,
      missingHppCount: missingHpp.length,
      activeMissingHppCount: activeMissingHpp.length,
      weakTitleCount: weakTitles.length,
      slowMovingCount: slowMoving.length,
      droppingCount: dropping.length,
    },
  };
}
