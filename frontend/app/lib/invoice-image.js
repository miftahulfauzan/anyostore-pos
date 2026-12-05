'use client';

// Render invoice menjadi gambar 1080 x 1440 (3:4) langsung di browser, lalu
// bagikan lewat Web Share API. Bila browser tidak mendukung berbagi file,
// gambar diunduh supaya tetap bisa dikirim manual (WhatsApp/Drive).

const OUTPUT_WIDTH = 1080;
const OUTPUT_HEIGHT = 1440;
const DENIM = '#1e3a5f';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e2e8f0';

const bankAccounts = [
  { bank: 'BCA', number: '0042813603' },
  { bank: 'MANDIRI', number: '1640000929465' },
];
const bankHolder = 'Miftahul Fauzan';
const bankNote = 'Jika sudah transfer mohon konfirmasinya ya ka';

export const rupiah = (value) => 'Rp' + Number(value || 0).toLocaleString('id-ID');
// Invoice memakai spasi setelah Rp agar angka sejajar rapi.
const money = (value) => 'Rp ' + Number(value || 0).toLocaleString('id-ID');

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function invoiceDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [year, month, day] = value.trim().split('-').map(Number);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${day} ${monthNames[month - 1]} ${year}`;
    }
  }
  const date = new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return '-';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value || 0);
  const month = Number(parts.find((p) => p.type === 'month')?.value || 0);
  const day = Number(parts.find((p) => p.type === 'day')?.value || 0);
  if (!year || month < 1 || month > 12 || !day) return '-';
  return `${day} ${monthNames[month - 1]} ${year}`;
}

export const showsAnyostoreBrand = (storeName) => !String(storeName || '').toUpperCase().includes('BASIK');
export const instagramFor = (storeName, storeAddress = '') => {
  const name = String(storeName || '').toUpperCase();
  const address = String(storeAddress || '').toUpperCase();
  if (name.includes('BASIK')) return '@basik.pgmta';
  if (name.includes('BLOK B') || name.includes('TOKO B') || address.includes('BLOK B')) return '@anyostore';
  return null;
};

/** Nomor HP/WhatsApp dari pengaturan (satu kolom, tiga kolom, atau daftar JSON). */
export function storePhones(settings = {}) {
  const list = [];
  const add = (value) => {
    const text = String(value ?? '').trim();
    if (text && !list.includes(text)) list.push(text);
  };
  const raw = settings.whatsapp_numbers;
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) parsed.forEach(add);
    } catch { /* daftar tidak valid, pakai kolom tunggal */ }
  } else if (Array.isArray(raw)) {
    raw.forEach(add);
  }
  add(settings.whatsapp_number);
  add(settings.whatsapp_number_2);
  add(settings.whatsapp_number_3);
  add(settings.store_phone);
  return list;
}

export function customerTierLabel(tier) {
  if (tier === 'semi_grosir') return 'Semi Grosir';
  if (tier === 'grosir_seri') return 'Grosir Seri';
  return 'Reguler';
}

function font(size, weight = 600) {
  return `${weight} ${size}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
}

function drawWhatsAppIcon(ctx, x, y, size, color, background) {
  ctx.save();
  // gelembung putih + ekor
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + size * 0.5, y + size * 0.47, size * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x + size * 0.12, y + size * 0.84);
  ctx.lineTo(x + size * 0.03, y + size * 0.99);
  ctx.lineTo(x + size * 0.36, y + size * 0.9);
  ctx.closePath();
  ctx.fill();
  // gagang telepon (warna latar agar terlihat seperti logo WhatsApp)
  ctx.strokeStyle = background;
  ctx.lineWidth = size * 0.15;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.34, y + size * 0.34);
  ctx.quadraticCurveTo(x + size * 0.36, y + size * 0.52, x + size * 0.62, y + size * 0.64);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + size * 0.3, y + size * 0.3);
  ctx.lineTo(x + size * 0.4, y + size * 0.4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + size * 0.66, y + size * 0.68);
  ctx.lineTo(x + size * 0.58, y + size * 0.58);
  ctx.stroke();
  ctx.restore();
}

function drawInstagramIcon(ctx, x, y, size, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.1);
  const inset = size * 0.08;
  ctx.beginPath();
  ctx.roundRect(x + inset, y + inset, size - inset * 2, size - inset * 2, size * 0.26);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size * 0.24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + size * 0.72, y + size * 0.28, size * 0.055, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/**
 * Gambar invoice ke kanvas 1080 x 1440.
 * payload: { storeName, storeAddress, phones[], instagram, invoiceNo, dateText,
 *            cashier, customerLabel, items[], subtotal, discount, total }
 */
export function renderInvoiceCanvas(payload) {
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_WIDTH;
  // Item banyak butuh kanvas lebih tinggi; 1440 tetap tinggi minimum (3:4).
  const itemEstimate = Array.isArray(payload.items) ? payload.items.length : 0;
  const rows = Array.isArray(payload.items) ? payload.items : [];
  const notesText = String(payload.notes || '').trim();
  const noteLinesEstimate = notesText
    ? Math.min(4, Math.max(1, Math.ceil(notesText.length / 52)))
    : 0;
  const shippingInfo = {
    name: String(payload.customerName || '').trim(),
    phone: String(payload.customerPhone || '').trim(),
    address: String(payload.customerAddress || '').trim(),
    expedition: String(payload.expedition || '').trim(),
  };
  const hasShipping = !!(shippingInfo.expedition || shippingInfo.phone || shippingInfo.address);
  const shippingEstimate = hasShipping
    ? 120 + Math.min(3, Math.max(1, Math.ceil(shippingInfo.address.length / 52))) * 30
    : 0;
  let canvasHeight = Math.max(
    OUTPUT_HEIGHT,
    1180 + itemEstimate * 52 + 38 + (noteLinesEstimate ? 42 + noteLinesEstimate * 28 : 0) + shippingEstimate,
  );
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, OUTPUT_WIDTH, canvasHeight);
  ctx.textBaseline = 'alphabetic';

  const pad = 72;
  const contentWidth = OUTPUT_WIDTH - pad * 2;
  const storeName = String(payload.storeName || 'Anyostore').trim();
  const brand = showsAnyostoreBrand(storeName);
  const initial = (storeName || 'A').trim().charAt(0).toUpperCase();
  // Gambar logo sudah dimuat lebih dulu (loadInvoiceLogo) dan dikirim lewat
  // payload.logo. Tanpa logo, kepala invoice memakai inisial nama toko.
  const logo = payload.logo || null;
  const phones = (payload.phones || []).filter(Boolean);
  const instagram = payload.instagram || null;

  // ===== Kepala (dua kolom) =====
  // Kiri: logo + nama toko + alamat. Kanan: nomor WhatsApp + Instagram.
  const headerTop = 0;
  const contactLines = [
    ...phones.map((phone) => ({ icon: 'wa', text: phone })),
    ...(instagram ? [{ icon: 'ig', text: instagram }] : []),
  ];
  const leftWidth = 500;
  // Alamat boleh terdiri dari maksimal 3 baris (Enter di pengaturan toko).
  const addressLines = String(payload.storeAddress || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => wrapText(ctx, line, font(19, 600), leftWidth - 120))
    .slice(0, 3);
  const leftBlockEstimate = (brand ? 34 + 24 : 42) + addressLines.length * 26;
  const rightBlockHeight = contactLines.length * 34;
  // Tinggi bar mengikuti isi + margin atas/bawah yang sama, supaya blok kiri
  // (logo+teks) dan kontak kanan benar-benar center di dalam header.
  const headerPadding = 34;
  const headerHeight = Math.max(200, Math.max(leftBlockEstimate, rightBlockHeight) + headerPadding * 2);

  ctx.fillStyle = DENIM;
  ctx.fillRect(0, headerTop, OUTPUT_WIDTH, headerHeight);

  // blok kiri: logo + nama toko + alamat, rata kiri dan saling center vertikal
  const logoSize = 84;
  const nameX = pad + logoSize + 22;

  const leftLines = [];
  if (brand) {
    leftLines.push({ text: 'ANYOSTORE', font: font(30, 900), height: 34, color: '#ffffff' });
    leftLines.push({ text: storeName.toUpperCase(), font: font(16, 800), height: 24, color: 'rgba(255,255,255,.82)', spacing: 1.4 });
  } else {
    leftLines.push({ text: storeName, font: font(36, 900), height: 42, color: '#ffffff' });
  }
  addressLines.forEach((line) => leftLines.push({ text: line, font: font(19, 600), height: 26, color: 'rgba(255,255,255,.9)' }));

  const textHeight = leftLines.reduce((total, line) => total + line.height, 0);
  const logoY = (headerHeight - logoSize) / 2;
  const logoCenterY = logoY + logoSize / 2;

  // logo
  if (logo) {
    // Logo toko asli: latar putih + sudut membulat 22 px, isi gambar menutup
    // penuh (cover) supaya tidak ada sisa putih di dalam bingkai.
    ctx.save();
    roundedRect(ctx, pad, logoY, logoSize, logoSize, 22);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.clip();
    drawCoverImage(ctx, logo, pad, logoY, logoSize, logoSize);
    ctx.restore();
  } else {
    roundedRect(ctx, pad, logoY, logoSize, logoSize, 22);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.fillStyle = DENIM;
    ctx.font = font(44, 900);
    ctx.textAlign = 'center';
    ctx.fillText(initial, pad + logoSize / 2, logoY + logoSize / 2 + 16);
  }

  // teks kiri (blok teks ikut center terhadap logo)
  ctx.textAlign = 'left';
  let leftTextY = logoCenterY - textHeight / 2;
  leftLines.forEach((line) => {
    ctx.font = line.font;
    ctx.fillStyle = line.color;
    const baseline = leftTextY + line.height * 0.72;
    if (line.spacing) drawSpacedText(ctx, line.text, nameX, baseline, line.spacing);
    else ctx.fillText(line.text, nameX, baseline);
    leftTextY += line.height;
  });

  // kontak kanan: satu kolom ikon + teks, rata tengah vertikal tiap baris
  if (contactLines.length) {
    const iconBox = 26;
    const gap = 10;
    ctx.font = font(21, 700);
    const textWidth = Math.max(...contactLines.map((line) => ctx.measureText(line.text).width));
    const blockWidth = iconBox + gap + textWidth;
    const iconX = OUTPUT_WIDTH - pad - blockWidth;
    const lineHeight = 36;
    const contactBlockHeight = contactLines.length * lineHeight;
    let rowTop = (headerHeight - contactBlockHeight) / 2;
    contactLines.forEach((line) => {
      const centerY = rowTop + lineHeight / 2;
      if (line.icon === 'wa') {
        drawWhatsAppIcon(ctx, iconX, centerY - iconBox / 2, iconBox, '#ffffff', DENIM);
      } else if (line.icon === 'ig') {
        drawInstagramIcon(ctx, iconX, centerY - iconBox / 2, iconBox, 'rgba(255,255,255,.95)');
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = font(21, 700);
      ctx.fillText(line.text, iconX + iconBox + gap, centerY + 7);
      rowTop += lineHeight;
    });
    ctx.textAlign = 'right';
  }

  // ===== Baris dokumen =====
  let y = headerHeight;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(OUTPUT_WIDTH - pad, y);
  ctx.stroke();

  const docHeight = 74;
  ctx.textAlign = 'left';
  ctx.fillStyle = DENIM;
  ctx.font = font(22, 800);
  drawSpacedText(ctx, 'INVOICE', pad, y + 48, 5);
  ctx.textAlign = 'right';
  ctx.fillStyle = INK;
  ctx.font = font(24, 800);
  ctx.fillText(String(payload.invoiceNo || '-'), OUTPUT_WIDTH - pad, y + 48);
  y += docHeight;
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(OUTPUT_WIDTH - pad, y);
  ctx.stroke();

  // ===== Meta (4 kolom) =====
  const metaTop = y + 26;
  const metaColumns = [
    ['TANGGAL', payload.dateText || '-', 1.25],
    ['KASIR', payload.cashier || '-', 0.95],
    ['PELANGGAN', payload.customerLabel || 'Umum', 1.35],
    ['STATUS', 'Tagihan', 0.8],
  ];
  const metaUnit = contentWidth / metaColumns.reduce((total, column) => total + column[2], 0);
  let metaX = pad;
  metaColumns.forEach(([label, value, ratio]) => {
    const columnWidth = metaUnit * ratio;
    const x = metaX;
    metaX += columnWidth;
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED;
    ctx.font = font(17, 800);
    drawSpacedText(ctx, label, x, metaTop, 1.6);
    ctx.fillStyle = INK;
    ctx.font = font(22, 700);
    const lines = wrapText(ctx, String(value), font(22, 700), columnWidth - 16);
    lines.slice(0, 2).forEach((text, lineIndex) => ctx.fillText(text, x, metaTop + 34 + lineIndex * 30));
  });
  y = metaTop + 84;
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(OUTPUT_WIDTH - pad, y);
  ctx.stroke();

  // ===== Item =====
  const colAmount = OUTPUT_WIDTH - pad;
  const amountWidth = 200;
  const amountLeft = colAmount - amountWidth;
  const colQty = amountLeft - 56;
  const colPrice = colQty - 250;
  const numberWidth = Math.max(42, String(rows.length).length * 22 + 12);
  const productNameX = pad + numberWidth;
  y += 40;
  ctx.textAlign = 'left';
  ctx.fillStyle = MUTED;
  ctx.font = font(17, 800);
  drawSpacedText(ctx, 'NO.', pad, y, 1.6);
  drawSpacedText(ctx, 'BARANG', productNameX, y, 1.6);
  ctx.textAlign = 'left';
  ctx.fillText('HARGA/PCS', colPrice, y);
  ctx.textAlign = 'center';
  ctx.fillText('QTY', colQty, y);
  ctx.textAlign = 'right';
  ctx.fillText('JUMLAH', colAmount, y);
  y += 18;
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(OUTPUT_WIDTH - pad, y);
  ctx.stroke();

  // Satu baris per barang: nama (kiri) · harga/pcs + varian (kanan) · qty · jumlah.
  rows.forEach((item, index) => {
    y += 38;
    ctx.textAlign = 'left';
    ctx.font = font(24, 700);
    ctx.fillStyle = INK;
    ctx.fillText(String(index + 1), pad, y);
    const nameText = fitText(ctx, item.name || '-', font(24, 700), colPrice - productNameX - 16);
    ctx.fillText(nameText, productNameX, y);

    // HARGA/PCS (kolom tetap, rata kiri) — hitam agar terbaca seperti nama barang.
    ctx.fillStyle = INK;
    ctx.font = font(20, 600);
    ctx.fillText(Number(item.price) > 0 ? `${money(item.price)}/pcs` : '-', colPrice, y);

    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = font(24, 600);
    ctx.fillText(String(item.qty ?? 0), colQty, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = INK;
    ctx.font = font(24, 700);
    ctx.fillText(money(item.subtotal), colAmount, y);

    y += 14;
    ctx.strokeStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(OUTPUT_WIDTH - pad, y);
    ctx.stroke();
  });

  // ===== Ringkasan =====
  y += 34;
  const summaryLeft = OUTPUT_WIDTH - pad - 320;
  const summaryRow = (label, value) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = font(22, 600);
    ctx.fillText(label, summaryLeft, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = INK;
    ctx.font = font(22, 700);
    ctx.fillText(value, OUTPUT_WIDTH - pad, y);
    y += 38;
  };
  const totalQty = rows.reduce((total, item) => total + (Number(item.qty) || 0), 0);
  summaryRow('Total Qty', `${totalQty} pcs`);
  summaryRow('Subtotal', money(payload.subtotal));
  if (Number(payload.discount) > 0) summaryRow('Diskon', '-' + money(payload.discount));

  y += 18;
  const totalBoxHeight = 74;
  roundedRect(ctx, summaryLeft - 18, y - 36, OUTPUT_WIDTH - pad - summaryLeft + 18, totalBoxHeight, 16);
  ctx.fillStyle = '#eef3fb';
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = DENIM;
  ctx.font = font(28, 800);
  ctx.fillText('Total', summaryLeft, y + 12);
  ctx.textAlign = 'right';
  // Nilai besar (di atas Rp1 juta) bisa menabrak label; perkecil fontnya
  // sampai muat dengan jarak aman.
  const labelWidth = ctx.measureText('Total').width;
  const valueRightEdge = OUTPUT_WIDTH - pad - 4;
  const valueMaxWidth = valueRightEdge - (summaryLeft + labelWidth + 24);
  const valueText = money(payload.total);
  let valueFont = 38;
  ctx.font = font(valueFont, 900);
  while (valueFont > 22 && ctx.measureText(valueText).width > valueMaxWidth) {
    valueFont -= 2;
    ctx.font = font(valueFont, 900);
  }
  ctx.fillText(valueText, valueRightEdge, y + 16);
  y += totalBoxHeight + 10;

  // ===== Catatan transaksi (maksimal 4 baris) =====
  if (notesText) {
    const noteFont = font(19, 600);
    const noteLines = wrapText(ctx, notesText, noteFont, contentWidth - 40);
    const visible = noteLines.slice(0, 4);
    if (noteLines.length > 4 && visible.length) {
      visible[visible.length - 1] = fitText(ctx, `${visible[visible.length - 1]}...`, noteFont, contentWidth - 40);
    }
    const noteBoxHeight = 34 + visible.length * 26 + 12;
    y += 8;
    roundedRect(ctx, pad, y, contentWidth, noteBoxHeight, 14);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = DENIM;
    ctx.font = font(15, 800);
    drawSpacedText(ctx, 'CATATAN', pad + 18, y + 28, 1.4);
    let noteY = y + 54;
    visible.forEach((line) => {
      ctx.fillStyle = '#334155';
      ctx.font = noteFont;
      ctx.fillText(line, pad + 18, noteY);
      noteY += 26;
    });
    y += noteBoxHeight + 16;
  }

  // ===== Rekening + kaki: diletakkan di tengah sisa ruang kosong =====
  const bankBoxHeight = 214;
  const footerHeight = 112;
  const shipAddressLines = shippingInfo.address
    ? wrapText(ctx, shippingInfo.address, font(21, 600), contentWidth - 44 - 130).slice(0, 3)
    : [];
  const shippingRows =
    (shippingInfo.name ? 1 : 0) + (shippingInfo.phone ? 1 : 0) + (shipAddressLines.length ? 1 : 0);
  const shippingBoxHeight = hasShipping
    ? 66 + shippingRows * 32 + Math.max(0, shipAddressLines.length - 1) * 28 + 16
    : 0;
  const contentEnd = y;
  const freeSpace = canvasHeight - contentEnd - pad;
  const stackHeight =
    bankBoxHeight + footerHeight + (hasShipping ? shippingBoxHeight + 18 : 0);
  const gapTop = Math.min(140, Math.max(36, (freeSpace - stackHeight) / 2));
  y = contentEnd + gapTop;

  roundedRect(ctx, pad, y, contentWidth, bankBoxHeight, 18);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let bankY = y + 42;
  ctx.textAlign = 'left';
  ctx.fillStyle = DENIM;
  ctx.font = font(19, 800);
  drawSpacedText(ctx, 'REKENING', pad + 22, bankY, 2);
  bankY += 34;
  bankAccounts.forEach((account) => {
    ctx.strokeStyle = MUTED;
    ctx.lineWidth = 1.8;
    roundedRect(ctx, pad + 22, bankY - 16, 22, 22, 5);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = font(22, 800);
    ctx.fillText(account.bank, pad + 58, bankY);
    ctx.fillStyle = INK;
    ctx.font = font(22, 700);
    ctx.fillText(account.number, pad + 200, bankY);
    bankY += 34;
  });
  ctx.fillStyle = INK;
  ctx.font = font(21, 800);
  ctx.fillText(`a.n ${bankHolder}`, pad + 22, bankY);
  bankY += 28;
  ctx.fillStyle = '#475569';
  ctx.font = font(20, 600);
  ctx.fillText(bankNote, pad + 22, bankY);

  let shippingTop = 0;
  if (hasShipping) {
    shippingTop = y + bankBoxHeight + 18;
    roundedRect(ctx, pad, shippingTop, contentWidth, shippingBoxHeight, 18);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = DENIM;
    ctx.font = font(19, 800);
    drawSpacedText(ctx, 'PENGIRIMAN', pad + 22, shippingTop + 34, 2);

    if (shippingInfo.expedition) {
      ctx.font = font(19, 800);
      const pillText = shippingInfo.expedition.toUpperCase();
      const pillWidth = ctx.measureText(pillText).width + 30;
      roundedRect(ctx, OUTPUT_WIDTH - pad - 22 - pillWidth, shippingTop + 14, pillWidth, 32, 8);
      ctx.fillStyle = '#eef3fb';
      ctx.fill();
      ctx.fillStyle = DENIM;
      ctx.textAlign = 'center';
      ctx.fillText(pillText, OUTPUT_WIDTH - pad - 22 - pillWidth / 2, shippingTop + 36);
      ctx.textAlign = 'left';
    }

    const labelX = pad + 22;
    const valueX = labelX + 130;
    let shipY = shippingTop + 68;
    const shipRow = (label, value) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.font = font(15, 800);
      drawSpacedText(ctx, label.toUpperCase(), labelX, shipY, 1.2);
      ctx.fillStyle = INK;
      ctx.font = font(21, 700);
      ctx.fillText(
        fitText(ctx, value, font(21, 700), OUTPUT_WIDTH - pad - 22 - valueX),
        valueX,
        shipY,
      );
      shipY += 32;
    };
    if (shippingInfo.name) shipRow('Penerima', shippingInfo.name);
    if (shippingInfo.phone) shipRow('No. HP', shippingInfo.phone);
    if (shipAddressLines.length) {
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.font = font(15, 800);
      drawSpacedText(ctx, 'ALAMAT', labelX, shipY, 1.2);
      ctx.fillStyle = INK;
      ctx.font = font(21, 600);
      shipAddressLines.forEach((line, index) => ctx.fillText(line, valueX, shipY + index * 28));
    }
  }

  let footerY =
    (hasShipping ? shippingTop + shippingBoxHeight : y + bankBoxHeight) + 46;
  ctx.textAlign = 'center';
  ctx.fillStyle = DENIM;
  ctx.font = font(22, 800);
  ctx.fillText('Terima kasih sudah berbelanja', OUTPUT_WIDTH / 2, footerY);
  footerY += 34;
  ctx.font = font(20, 800);
  ctx.fillText('cek produk kami lainnya grosir.anyostore.id', OUTPUT_WIDTH / 2, footerY);

  // Pangkas ruang kosong berlebih, tetapi jangan kurang dari 1440 (3:4).
  const finalHeight = Math.max(OUTPUT_HEIGHT, Math.round(footerY + 56));
  if (finalHeight < canvasHeight) {
    const trimmed = document.createElement('canvas');
    trimmed.width = OUTPUT_WIDTH;
    trimmed.height = finalHeight;
    const trimmedCtx = trimmed.getContext('2d');
    trimmedCtx.fillStyle = '#ffffff';
    trimmedCtx.fillRect(0, 0, OUTPUT_WIDTH, finalHeight);
    trimmedCtx.drawImage(canvas, 0, 0);
    return trimmed;
  }
  return canvas;
}

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

/// Gambar `image` memenuhi kotak (cover): sisi terpanjang dipotong di tengah.
function drawCoverImage(ctx, image, x, y, width, height) {
  const ratio = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * ratio;
  const drawHeight = image.height * ratio;
  ctx.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
}

/// URL logo kepala invoice untuk satu cabang. Kosong bila logo dimatikan
/// (`show_logo = false`) atau belum di-upload.
export function storeLogoUrl(store = {}, apiBase = '/api') {
  if (String(store?.show_logo ?? '').toLowerCase() === 'false') return '';
  const path = String(store?.invoice_logo || store?.store_logo || '').trim();
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const root = String(apiBase || '/api').replace(/\/api\/?$/, '');
  return `${root}${path.startsWith('/') ? path : `/${path}`}`;
}

/// Muat logo sebagai HTMLImageElement. Gagal/timeout = null (tetap cetak).
export function loadInvoiceLogo(url, timeoutMs = 2500) {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    image.onload = () => {
      clearTimeout(timer);
      finish(image.width > 0 && image.height > 0 ? image : null);
    };
    image.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    image.src = url;
  });
}

function drawSpacedText(ctx, text, x, y, spacing) {
  const chars = [...String(text)];
  const width = chars.reduce((total, char) => total + ctx.measureText(char).width + spacing, 0) - spacing;
  const align = ctx.textAlign;
  let cursor = x;
  if (align === 'right') cursor = x - width;
  else if (align === 'center') cursor = x - width / 2;
  chars.forEach((char) => {
    ctx.fillText(char, cursor, y);
    cursor += ctx.measureText(char).width + spacing;
  });
  ctx.textAlign = align;
}

function fitText(ctx, text, textFont, maxWidth) {
  const previous = ctx.font;
  ctx.font = textFont;
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= maxWidth) {
    ctx.font = previous;
    return value;
  }
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  ctx.font = previous;
  return `${cut}…`;
}

function wrapText(ctx, text, textFont, maxWidth) {
  const previous = ctx.font;
  ctx.font = textFont;
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  });
  if (line) lines.push(line);
  ctx.font = previous;
  return lines.length ? lines : [''];
}

/** Ubah kanvas menjadi Blob PNG. */
function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

export async function createInvoiceCanvas(payload, { paidWatermark = false } = {}) {
  if (document.fonts?.ready) {
    try { await document.fonts.ready; } catch { /* font sistem tetap dipakai */ }
  }
  const logo = payload.logo || (payload.logoUrl ? await loadInvoiceLogo(payload.logoUrl) : null);
  const canvas = renderInvoiceCanvas(logo ? { ...payload, logo } : payload);
  if (paidWatermark) {
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.font = font(90, 800);
    ctx.fillStyle = 'rgba(30, 58, 95, 0.20)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PAID / LUNAS', canvas.width / 2, canvas.height / 2);
    ctx.restore();
  }
  return canvas;
}

/**
 * Bagikan gambar invoice. Mengembalikan 'shared' bila memakai Web Share API,
 * atau 'downloaded' bila file diunduh.
 */
export async function shareInvoiceImage(payload, { paidWatermark = false } = {}) {
  const canvas = await createInvoiceCanvas(payload, { paidWatermark });
  const blob = await canvasToBlob(canvas);
  if (!blob) throw new Error('Gambar invoice gagal dibuat');
  const safeName = String(payload.invoiceNo || 'invoice').replace(/[^A-Za-z0-9-]/g, '');
  const file = new File([blob], `invoice-${safeName}.png`, { type: 'image/png' });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `Invoice ${payload.invoiceNo}`, text: `Invoice ${payload.invoiceNo}` });
      return 'shared';
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelled';
      if (error.name !== 'NotAllowedError') throw error;
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
