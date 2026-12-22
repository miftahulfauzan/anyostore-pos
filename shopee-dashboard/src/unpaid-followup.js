export const FOLLOWUP_MAX_ATTEMPTS = 2;
export const FOLLOWUP_MIN_AGE_MINUTES = 30;
export const FOLLOWUP_MIN_GAP_MS = 6 * 60 * 60 * 1000;
export const FOLLOWUP_WINDOW_START_HOUR = 8;
export const FOLLOWUP_WINDOW_END_HOUR = 21;

export function formatRupiah(value) {
  const amount = Math.round(Number(value) || 0);
  return `Rp${amount.toLocaleString('id-ID')}`;
}

export function jakartaHour(nowMs) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false }).formatToParts(new Date(nowMs));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  return hour === 24 ? 0 : hour;
}

export function isWithinFollowupWindow(nowMs) {
  const hour = jakartaHour(nowMs);
  return hour >= FOLLOWUP_WINDOW_START_HOUR && hour < FOLLOWUP_WINDOW_END_HOUR;
}

export function firstItemName(order) {
  const item = Array.isArray(order?.item_list) ? order.item_list[0] : null;
  return String(item?.item_name || item?.model_name || '').trim();
}

export function applyTemplate(template, { orderSn, totalAmount, itemName }) {
  return String(template || '')
    .replaceAll('{order_sn}', String(orderSn || ''))
    .replaceAll('{total}', formatRupiah(totalAmount))
    .replaceAll('{item}', String(itemName || '').slice(0, 80).trim());
}

export function buildReminderMessage({ orderSn, totalAmount, itemName, attempt = 1, templates }) {
  const shortItem = itemName ? String(itemName).slice(0, 60).trim() : '';
  const total = formatRupiah(totalAmount);
  const custom = Number(attempt) <= 1 ? templates?.attempt1 : templates?.attempt2;
  if (custom && String(custom).trim()) {
    return applyTemplate(custom, { orderSn, totalAmount, itemName: shortItem });
  }
  const itemPart = shortItem ? ` untuk ${shortItem}` : '';
  if (Number(attempt) <= 1) {
    return `Halo Kak 👋 Terima kasih sudah checkout${itemPart} di Anyostore. Pesanan Kakak *${orderSn}* (total ${total}) belum tercatat lunas. Kalau ada kendala pembayaran atau mau ganti varian/ongkir, kabari ya Kak. Kalau sudah bayar, abaikan pesan ini. Terima kasih 🙏`;
  }
  return `Halo Kak, pesanan *${orderSn}* (total ${total}) belum dibayar dan akan dibatalkan otomatis oleh Shopee kalau lewat batas waktu. Kalau masih mau, selesaikan pembayaran di menu *Pesanan → Belum Bayar* ya Kak. Stok sudah kami siapkan untuk Kakak. Butuh bantuan? Balas chat ini saja 😊`;
}

export function evaluateUnpaidFollowup({
  order,
  record,
  nowMs,
  dryRun = false,
  templates,
  maxAttempts = FOLLOWUP_MAX_ATTEMPTS,
  minAgeMinutes = FOLLOWUP_MIN_AGE_MINUTES,
  minGapMs = FOLLOWUP_MIN_GAP_MS,
}) {
  const orderSn = String(order?.order_sn || '').trim();
  if (!orderSn) return { action: 'skip', reason: 'missing_order_sn' };
  if (String(order?.order_status || '') !== 'UNPAID') return { action: 'skip', reason: 'not_unpaid', orderSn };
  const buyerUserId = Number(order?.buyer_user_id || 0);
  if (!Number.isSafeInteger(buyerUserId) || buyerUserId <= 0) return { action: 'skip', reason: 'missing_buyer', orderSn };
  const createTimeMs = Number(order?.create_time || 0) * 1000;
  if (!createTimeMs) return { action: 'skip', reason: 'missing_create_time', orderSn };
  if (nowMs - createTimeMs < minAgeMinutes * 60 * 1000) return { action: 'skip', reason: 'too_new', orderSn };
  const count = Number(record?.count || 0);
  if (count >= maxAttempts) return { action: 'skip', reason: 'max_attempts_reached', orderSn };
  const lastSentAt = Number(record?.lastSentAt || 0) * 1000;
  if (lastSentAt && nowMs - lastSentAt < minGapMs) return { action: 'skip', reason: 'cooldown', orderSn };
  const attempt = count + 1;
  const message = buildReminderMessage({
    orderSn,
    totalAmount: order?.total_amount,
    itemName: firstItemName(order),
    attempt,
    templates,
  });
  return { action: dryRun ? 'preview' : 'send', orderSn, buyerUserId, attempt, message };
}
