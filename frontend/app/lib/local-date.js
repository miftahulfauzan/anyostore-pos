// Tanggal lokal Asia/Jakarta (WIB) — jangan pakai toISOString().slice(0,10)
// (UTC) untuk "hari ini", karena antara 00:00–07:00 WIB hasilnya salah sehari.
const WIB_TIME_ZONE = 'Asia/Jakarta';

export function localDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function localMonthStartString(date = new Date()) {
  return `${localDateString(date).slice(0, 8)}01`;
}

// Format tampilan tanggal tanggal/bulan/tahun (DD/MM/YYYY) dengan zona waktu WIB.
export function formatDisplayDate(value) {
  if (!value) return '-';
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-');
    return `${day}/${month}/${year}`;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    const head = text.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head.split('-').reverse().join('/') : head;
  }
  const [year, month, day] = localDateString(parsed).split('-');
  return `${day}/${month}/${year}`;
}
