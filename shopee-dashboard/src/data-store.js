import crypto from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ADS_PPN_RATE, applyAdsPpn } from './shopee-api.js';

function normalizeAdsEntry(entry = {}) {
  const raw = Math.max(0, Number(entry.spend) || 0);
  const expenseIncludesPpn = entry.expenseIncludesPpn === true;
  const spend = expenseIncludesPpn ? Math.round(raw) : applyAdsPpn(raw);
  const spendExPpn = Math.round(spend / (1 + ADS_PPN_RATE));
  return {
    shopId: String(entry.shopId || 'all').trim() || 'all',
    date: String(entry.date || '').trim(),
    spend,
    gmv: Math.max(0, Math.round(Number(entry.gmv) || 0)),
    clicks: Math.max(0, Math.round(Number(entry.clicks) || 0)),
    orders: Math.max(0, Math.round(Number(entry.orders) || 0)),
    expenseIncludesPpn: true,
    ppnRate: ADS_PPN_RATE,
    spendExPpn,
    ppnAmount: Math.round(spend - spendExPpn),
  };
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  try {
    await writeFile(tmpPath, JSON.stringify(data), { mode: 0o600 });
    await rename(tmpPath, filePath);
  } catch (error) {
    await unlink(tmpPath).catch(() => {});
    throw error;
  }
}

export function createDataStore(dataDir) {
  const hppPath = join(dataDir, 'hpp.json');
  const adsPath = join(dataDir, 'ads.json');
  const affiliatesPath = join(dataDir, 'affiliates.json');
  const videosPath = join(dataDir, 'videos.json');
  const posStockPath = join(dataDir, 'pos-stock.json');
  const opexPath = join(dataDir, 'opex.json');
  const unpaidFollowupPath = join(dataDir, 'unpaid-followups.json');
  const healthSnapshotsPath = join(dataDir, 'health-snapshots.json');
  const auditLogPath = join(dataDir, 'audit-log.json');
  const campaignEditsPath = join(dataDir, 'campaign-edits.json');
  const followupTemplatesPath = join(dataDir, 'followup-templates.json');
  const faqPath = join(dataDir, 'faq-autoreply.json');
  const faqLogPath = join(dataDir, 'faq-auto-reply-log.json');
  const reviewSummaryPath = join(dataDir, 'review-summary.json');
  const boostPath = join(dataDir, 'product-boost.json');
  const productSnapshotsPath = join(dataDir, 'product-snapshots.json');
  const notifyPath = join(dataDir, 'notifications.json');

  return {
    async loadHpp() {
      const data = await readJsonFile(hppPath, { items: {} });
      return data && typeof data.items === 'object' && !Array.isArray(data.items) ? data.items : {};
    },

    async saveHpp(items) {
      const sanitized = {};
      for (const [key, value] of Object.entries(items || {})) {
        const id = String(key).trim();
        const cost = Number(value);
        if (id && Number.isFinite(cost) && cost >= 0) sanitized[id] = Math.round(cost);
      }
      await writeJsonAtomic(hppPath, { items: sanitized, updatedAt: Date.now() });
      return sanitized;
    },

    async loadUnpaidFollowups() {
      const data = await readJsonFile(unpaidFollowupPath, { records: {} });
      return data && typeof data.records === 'object' && !Array.isArray(data.records) ? data.records : {};
    },

    async saveUnpaidFollowups(records) {
      const sanitized = {};
      for (const [key, value] of Object.entries(records || {})) {
        const sn = String(key).trim();
        if (!sn || !value || typeof value !== 'object') continue;
        sanitized[sn] = {
          count: Math.max(0, Math.round(Number(value.count) || 0)),
          lastSentAt: Math.max(0, Math.round(Number(value.lastSentAt) || 0)),
          buyerUserId: Math.round(Number(value.buyerUserId) || 0),
        };
      }
      await writeJsonAtomic(unpaidFollowupPath, { records: sanitized, updatedAt: Date.now() });
      return sanitized;
    },

    async loadHealthSnapshots() {
      const data = await readJsonFile(healthSnapshotsPath, { items: [] });
      return Array.isArray(data?.items) ? data.items : [];
    },

    async saveHealthSnapshots(items) {
      const sanitized = (Array.isArray(items) ? items : [])
        .filter((item) => item && typeof item === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || '')))
        .map((item) => ({
          date: String(item.date),
          rating: Number(item.rating || 0),
          metrics: item.metrics && typeof item.metrics === 'object' ? item.metrics : {},
        }))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-120);
      await writeJsonAtomic(healthSnapshotsPath, { items: sanitized, updatedAt: Date.now() });
      return sanitized;
    },

    async loadAuditLog() {
      const data = await readJsonFile(auditLogPath, { items: [] });
      return Array.isArray(data?.items) ? data.items : [];
    },

    async appendAuditLog(entry) {
      const items = await this.loadAuditLog();
      items.push({
        at: Date.now(),
        actor: String(entry?.actor || 'system').slice(0, 64),
        action: String(entry?.action || '').slice(0, 80),
        target: String(entry?.target || '').slice(0, 160),
        detail: entry?.detail && typeof entry.detail === 'object' ? entry.detail : {},
      });
      const trimmed = items.slice(-500);
      await writeJsonAtomic(auditLogPath, { items: trimmed, updatedAt: Date.now() });
      return trimmed;
    },

    async loadCampaignEdits() {
      const data = await readJsonFile(campaignEditsPath, { records: {} });
      return data && typeof data.records === 'object' && !Array.isArray(data.records) ? data.records : {};
    },

    async saveCampaignEdits(records) {
      await writeJsonAtomic(campaignEditsPath, { records: records || {}, updatedAt: Date.now() });
      return records || {};
    },

    async loadFollowupTemplates() {
      const data = await readJsonFile(followupTemplatesPath, { attempt1: '', attempt2: '' });
      return {
        attempt1: String(data?.attempt1 || ''),
        attempt2: String(data?.attempt2 || ''),
      };
    },

    async saveFollowupTemplates({ attempt1, attempt2 }) {
      const saved = {
        attempt1: String(attempt1 || '').slice(0, 1000),
        attempt2: String(attempt2 || '').slice(0, 1000),
      };
      await writeJsonAtomic(followupTemplatesPath, { ...saved, updatedAt: Date.now() });
      return saved;
    },

    async loadFaqAutoReply() {
      const data = await readJsonFile(faqPath, { rules: [], lastRunAt: 0, repliedIds: [] });
      const clampHour = (value, fallback) => {
        const num = Number(value);
        return Number.isFinite(num) && num >= 0 && num <= 23 ? Math.round(num) : fallback;
      };
      return {
        rules: Array.isArray(data?.rules) ? data.rules : [],
        lastRunAt: Number(data?.lastRunAt || 0),
        repliedIds: Array.isArray(data?.repliedIds) ? data.repliedIds : [],
        activeStartHour: clampHour(data?.activeStartHour, 8),
        activeEndHour: clampHour(data?.activeEndHour, 22),
        maxRepliesPerBuyerPerDay: Math.max(1, Math.min(10, Math.round(Number(data?.maxRepliesPerBuyerPerDay || 2)))),
      };
    },

    async saveFaqAutoReply(state) {
      const rules = (Array.isArray(state?.rules) ? state.rules : []).map((rule) => ({
        id: String(rule.id || '').slice(0, 60),
        keyword: String(rule.keyword || '').trim().slice(0, 120),
        reply: String(rule.reply || '').trim().slice(0, 1000),
        enabled: rule.enabled !== false,
      })).filter((rule) => rule.id && rule.keyword && rule.reply);
      const clampHour = (value, fallback) => {
        const num = Number(value);
        return Number.isFinite(num) && num >= 0 && num <= 23 ? Math.round(num) : fallback;
      };
      const saved = {
        rules,
        lastRunAt: Math.max(0, Number(state?.lastRunAt || 0)),
        repliedIds: (Array.isArray(state?.repliedIds) ? state.repliedIds : []).map(String).slice(-500),
        activeStartHour: clampHour(state?.activeStartHour, 8),
        activeEndHour: clampHour(state?.activeEndHour, 22),
        maxRepliesPerBuyerPerDay: Math.max(1, Math.min(10, Math.round(Number(state?.maxRepliesPerBuyerPerDay || 2)))),
      };
      await writeJsonAtomic(faqPath, { ...saved, updatedAt: Date.now() });
      return saved;
    },

    async loadFaqLog() {
      const data = await readJsonFile(faqLogPath, { items: [] });
      return Array.isArray(data?.items) ? data.items : [];
    },

    async appendFaqLog(entry) {
      const items = await this.loadFaqLog();
      items.push({
        at: Number(entry?.at || Date.now()),
        conversationId: String(entry?.conversationId || ''),
        buyerId: String(entry?.buyerId || ''),
        buyer: String(entry?.buyer || '').slice(0, 120),
        messageId: String(entry?.messageId || ''),
        keyword: String(entry?.keyword || '').slice(0, 120),
        reply: String(entry?.reply || '').slice(0, 500),
        status: String(entry?.status || 'sent'),
        error: String(entry?.error || '').slice(0, 200),
      });
      const trimmed = items.slice(-300);
      await writeJsonAtomic(faqLogPath, { items: trimmed, updatedAt: Date.now() });
      return trimmed;
    },

    async loadBoostConfig() {
      const data = await readJsonFile(boostPath, { enabled: false, itemIds: [], lastRunAt: 0, lastResult: null });
      const cleanIds = (list) => (Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
      return {
        enabled: Boolean(data?.enabled),
        itemIds: [...new Set(cleanIds(data?.itemIds))].slice(0, 5),
        autoRotate: Boolean(data?.autoRotate),
        candidateIds: [...new Set(cleanIds(data?.candidateIds))].slice(0, 60),
        rotationIndex: Math.max(0, Math.round(Number(data?.rotationIndex || 0))),
        lastRunAt: Number(data?.lastRunAt || 0),
        lastResult: data?.lastResult && typeof data.lastResult === 'object' ? data.lastResult : null,
      };
    },

    async saveBoostConfig(config) {
      const cleanIds = (list) => (Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
      const saved = {
        enabled: Boolean(config?.enabled),
        itemIds: [...new Set(cleanIds(config?.itemIds))].slice(0, 5),
        autoRotate: Boolean(config?.autoRotate),
        candidateIds: [...new Set(cleanIds(config?.candidateIds))].slice(0, 60),
        rotationIndex: Math.max(0, Math.round(Number(config?.rotationIndex || 0))),
        lastRunAt: Math.max(0, Number(config?.lastRunAt || 0)),
        lastResult: config?.lastResult && typeof config.lastResult === 'object' ? config.lastResult : null,
      };
      await writeJsonAtomic(boostPath, { ...saved, updatedAt: Date.now() });
      return saved;
    },

    async loadProductSnapshots() {
      const data = await readJsonFile(productSnapshotsPath, { items: [] });
      return Array.isArray(data?.items) ? data.items : [];
    },

    async saveProductSnapshot(snapshot) {
      const date = String(snapshot?.date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Tanggal snapshot tidak valid.');
      const items = await this.loadProductSnapshots();
      const next = items.filter((item) => item.date !== date);
      next.push({
        date,
        capturedAt: Date.now(),
        products: (Array.isArray(snapshot.products) ? snapshot.products : []).slice(0, 300).map((p) => ({
          id: String(p.id || ''),
          name: String(p.name || '').slice(0, 160),
          stock: Number(p.stock || 0),
          posStock: p.posStock === null || p.posStock === undefined ? null : Number(p.posStock),
          orders7d: Number(p.orders7d || 0),
          revenue: Number(p.revenue || 0),
        })),
      });
      const trimmed = next.sort((a, b) => a.date.localeCompare(b.date)).slice(-90);
      await writeJsonAtomic(productSnapshotsPath, { items: trimmed, updatedAt: Date.now() });
      return trimmed;
    },

    async loadReviewSummary() {
      const data = await readJsonFile(reviewSummaryPath, { items: {} });
      return data && typeof data.items === 'object' && !Array.isArray(data.items) ? data.items : {};
    },

    async saveReviewSummary(items) {
      await writeJsonAtomic(reviewSummaryPath, { items: items || {}, updatedAt: Date.now() });
      return items || {};
    },

    async loadPosStock() {
      const data = await readJsonFile(posStockPath, { items: {}, syncedAt: 0 });
      return {
        items: data && typeof data.items === 'object' && !Array.isArray(data.items) ? data.items : {},
        syncedAt: Number(data?.syncedAt || 0),
      };
    },

    async savePosStock(items) {
      const sanitized = {};
      for (const [key, value] of Object.entries(items || {})) {
        const id = String(key).trim();
        const stock = Number(value);
        if (id && Number.isFinite(stock)) sanitized[id] = Math.round(stock);
      }
      const syncedAt = Date.now();
      await writeJsonAtomic(posStockPath, { items: sanitized, syncedAt });
      return { items: sanitized, syncedAt };
    },

    async loadAds() {
      const data = await readJsonFile(adsPath, { entries: [] });
      const entries = Array.isArray(data?.entries) ? data.entries : [];
      // Entri lama belum bertanda PPN → migrasi di memori ke nilai termasuk PPN 11%.
      const migrated = entries.map((entry) => normalizeAdsEntry(entry));
      if (migrated.some((entry) => entry.expenseIncludesPpn) && entries.some((entry) => entry.expenseIncludesPpn !== true)) {
        await writeJsonAtomic(adsPath, { entries: migrated, updatedAt: Date.now() }).catch(() => {});
      }
      return migrated;
    },

    async saveAds(entries) {
      const byKey = new Map();
      for (const entry of entries || []) {
        const date = String(entry?.date || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        // Semua spend iklan disimpan sudah termasuk PPN 11% (lihat ADS_PPN_RATE).
        const normalized = normalizeAdsEntry(entry);
        byKey.set(`${normalized.shopId}:${date}`, normalized);
      }
      const sorted = [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date));
      await writeJsonAtomic(adsPath, { entries: sorted, updatedAt: Date.now() });
      return sorted;
    },

    async loadAffiliates() {
      const data = await readJsonFile(affiliatesPath, { entries: [] });
      return Array.isArray(data?.entries) ? data.entries : [];
    },

    async saveAffiliates(entries) {
      const byKey = new Map();
      for (const entry of entries || []) {
        const date = String(entry?.date || '').trim();
        const shopId = String(entry?.shopId || 'all').trim();
        const name = String(entry?.name || 'Affiliate').trim().slice(0, 120);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const orders = Math.max(0, Math.round(Number(entry.orders) || 0));
        const gmv = Math.max(0, Math.round(Number(entry.gmv) || 0));
        const commission = Math.max(0, Math.round(Number(entry.commission) || 0));
        byKey.set(`${shopId}:${date}:${name.toLowerCase()}`, { shopId, date, name, orders, gmv, commission });
      }
      const sorted = [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date));
      await writeJsonAtomic(affiliatesPath, { entries: sorted, updatedAt: Date.now() });
      return sorted;
    },

    async loadVideos() {
      const data = await readJsonFile(videosPath, { entries: [] });
      return Array.isArray(data?.entries) ? data.entries : [];
    },

    async saveVideos(entries) {
      const byKey = new Map();
      for (const entry of entries || []) {
        const date = String(entry?.date || '').trim();
        const shopId = String(entry?.shopId || 'all').trim();
        const title = String(entry?.title || 'Video Shopee').trim().slice(0, 140);
        const videoId = String(entry?.videoId || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const views = Math.max(0, Math.round(Number(entry.views) || 0));
        const likes = Math.max(0, Math.round(Number(entry.likes) || 0));
        const orders = Math.max(0, Math.round(Number(entry.orders) || 0));
        const gmv = Math.max(0, Math.round(Number(entry.gmv) || 0));
        const key = videoId ? `${shopId}:${videoId}` : `${shopId}:${date}:${title.toLowerCase()}`;
        byKey.set(key, { shopId, videoId, date, title, views, likes, orders, gmv });
      }
      const sorted = [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date));
      await writeJsonAtomic(videosPath, { entries: sorted, updatedAt: Date.now() });
      return sorted;
    },

    async loadSnapshot(shopId) {
      const safeId = String(shopId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) return null;
      return readJsonFile(join(dataDir, `snapshot-${safeId}.json`), null);
    },

    async saveSnapshot(shopId, snapshot) {
      const safeId = String(shopId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) return;
      await writeJsonAtomic(join(dataDir, `snapshot-${safeId}.json`), snapshot);
    },

    async loadOpex() {
      const data = await readJsonFile(opexPath, { dailyFixedCost: 0, packingPerOrder: 0 });
      return {
        dailyFixedCost: Math.max(0, Math.round(Number(data?.dailyFixedCost || 0))),
        packingPerOrder: Math.max(0, Math.round(Number(data?.packingPerOrder || 0))),
      };
    },

    async saveOpex(input) {
      const next = {
        dailyFixedCost: Math.max(0, Math.round(Number(input?.dailyFixedCost || 0))),
        packingPerOrder: Math.max(0, Math.round(Number(input?.packingPerOrder || 0))),
        updatedAt: Date.now(),
      };
      await writeJsonAtomic(opexPath, next);
      return next;
    },

    async loadNotifications() {
      const data = await readJsonFile(notifyPath, {});
      return {
        enabled: Boolean(data?.enabled),
        telegramBotToken: typeof data?.telegramBotToken === 'string' ? data.telegramBotToken : '',
        telegramChatId: typeof data?.telegramChatId === 'string' ? data.telegramChatId : '',
        dailyHourWib: Number.isInteger(data?.dailyHourWib) ? Math.min(23, Math.max(0, data.dailyHourWib)) : 7,
        lastSentDate: typeof data?.lastSentDate === 'string' ? data.lastSentDate : '',
      };
    },

    async saveNotifications(input) {
      const current = await this.loadNotifications();
      const next = {
        enabled: input?.enabled !== undefined ? Boolean(input.enabled) : current.enabled,
        telegramBotToken: typeof input?.telegramBotToken === 'string' && input.telegramBotToken.trim()
          ? input.telegramBotToken.trim()
          : current.telegramBotToken,
        telegramChatId: typeof input?.telegramChatId === 'string' ? input.telegramChatId.trim() : current.telegramChatId,
        dailyHourWib: Number.isFinite(Number(input?.dailyHourWib)) ? Math.min(23, Math.max(0, Math.round(Number(input.dailyHourWib)))) : current.dailyHourWib,
        lastSentDate: typeof input?.lastSentDate === 'string' ? input.lastSentDate : current.lastSentDate,
      };
      await writeJsonAtomic(notifyPath, next);
      return next;
    },
  };
}
