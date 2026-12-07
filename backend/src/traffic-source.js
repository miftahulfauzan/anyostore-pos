const UTM_ALIASES = new Map([
  ['wa', 'WhatsApp'],
  ['whatsapp', 'WhatsApp'],
  ['ig', 'Instagram'],
  ['instagram', 'Instagram'],
  ['fb', 'Facebook'],
  ['facebook', 'Facebook'],
  ['tiktok', 'TikTok'],
  ['tt', 'TikTok'],
  ['google', 'Google'],
  ['shopee', 'Shopee'],
  ['youtube', 'YouTube'],
  ['yt', 'YouTube'],
  ['link', 'Link Bio'],
  ['linkbio', 'Link Bio'],
  ['link_bio', 'Link Bio'],
]);

function normalizeUtmSource(raw) {
  const cleaned = String(raw || '').trim().slice(0, 80);
  if (!cleaned) return '';
  const alias = UTM_ALIASES.get(cleaned.toLowerCase());
  if (alias) return alias;
  return cleaned;
}

function normalizeHost(rawHost) {
  return String(rawHost || '')
    .split(':')[0]
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
}

function isAnyostoreHost(host) {
  return host === 'anyostore.id' || host.endsWith('.anyostore.id') || host === 'anyostore.my.id' || host.endsWith('.anyostore.my.id');
}

function classifyReferrer(referrer, currentHost = '') {
  const raw = String(referrer || '').trim();
  if (!raw) return { source: 'Direct / Langsung', medium: 'direct', referrer_host: '' };

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { source: 'Direct / Langsung', medium: 'direct', referrer_host: '' };
  }

  const host = normalizeHost(parsed.hostname);
  const current = normalizeHost(currentHost);
  if (!host) return { source: 'Direct / Langsung', medium: 'direct', referrer_host: '' };

  if ((current && host === current) || isAnyostoreHost(host)) {
    if (parsed.pathname.startsWith('/link')) {
      return { source: 'Link Bio', medium: 'internal', referrer_host: host.slice(0, 120) };
    }
    return { source: 'Internal (Anyostore)', medium: 'internal', referrer_host: host.slice(0, 120) };
  }

  if (host === 'google.com' || host.startsWith('google.') || host.endsWith('.google.com') || host.includes('.google.co.')) {
    return { source: 'Google', medium: 'organic', referrer_host: host.slice(0, 120) };
  }
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    return { source: 'Instagram', medium: 'social', referrer_host: host.slice(0, 120) };
  }
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    return { source: 'TikTok', medium: 'social', referrer_host: host.slice(0, 120) };
  }
  if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.com' || host.endsWith('.fb.com')) {
    return { source: 'Facebook', medium: 'social', referrer_host: host.slice(0, 120) };
  }
  if (host === 'whatsapp.com' || host.endsWith('.whatsapp.com') || host === 'wa.me') {
    return { source: 'WhatsApp', medium: 'social', referrer_host: host.slice(0, 120) };
  }
  if (host === 'shopee.co.id' || host.endsWith('.shopee.co.id') || host.startsWith('shopee.')) {
    return { source: 'Shopee', medium: 'marketplace', referrer_host: host.slice(0, 120) };
  }
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
    return { source: 'YouTube', medium: 'social', referrer_host: host.slice(0, 120) };
  }
  if (host === 't.co' || host === 'x.com' || host === 'twitter.com' || host.endsWith('.twitter.com')) {
    return { source: 'X / Twitter', medium: 'social', referrer_host: host.slice(0, 120) };
  }
  if (host === 'bing.com' || host.endsWith('.bing.com') || host === 'duckduckgo.com' || host === 'search.yahoo.com') {
    return { source: 'Search Lainnya', medium: 'organic', referrer_host: host.slice(0, 120) };
  }

  return { source: host.slice(0, 80), medium: 'referral', referrer_host: host.slice(0, 120) };
}

function classifyTrafficSource({ referrer, utmSource, utmMedium, currentHost } = {}) {
  const sourceFromUtm = normalizeUtmSource(utmSource);
  if (sourceFromUtm) {
    const medium = String(utmMedium || '').trim().toLowerCase().slice(0, 40) || 'utm';
    let refHost = '';
    try {
      if (referrer) refHost = normalizeHost(new URL(referrer).hostname).slice(0, 120);
    } catch {}
    return { source: sourceFromUtm, medium, referrer_host: refHost };
  }
  return classifyReferrer(referrer, currentHost);
}

module.exports = { classifyTrafficSource };
