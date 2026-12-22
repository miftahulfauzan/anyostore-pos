import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildReminderMessage,
  evaluateUnpaidFollowup,
  isWithinFollowupWindow,
  jakartaHour,
} from '../src/unpaid-followup.js';

function order(overrides = {}) {
  return {
    order_sn: '261222TEST01',
    order_status: 'UNPAID',
    buyer_user_id: 1088807354,
    total_amount: 182250,
    create_time: Math.floor(new Date('2026-12-22T10:00:00Z').getTime() / 1000),
    item_list: [{ item_name: 'Anyostore Kemeja Denim Wanita Cheongsam' }],
    ...overrides,
  };
}

test('buildReminderMessage menyertakan nomor order, total, dan item', () => {
  const first = buildReminderMessage({ orderSn: '261222TEST01', totalAmount: 182250, itemName: 'Kemeja Denim', attempt: 1 });
  assert.match(first, /261222TEST01/);
  assert.match(first, /Rp182\.250/);
  assert.match(first, /Kemeja Denim/);
  const second = buildReminderMessage({ orderSn: '261222TEST01', totalAmount: 182250, itemName: 'Kemeja Denim', attempt: 2 });
  assert.match(second, /dibatalkan otomatis/);
});

test('jakartaHour dan isWithinFollowupWindow memakai WIB', () => {
  assert.equal(jakartaHour(Date.parse('2026-12-23T01:00:00Z')), 8);
  assert.equal(isWithinFollowupWindow(Date.parse('2026-12-23T01:00:00Z')), true);
  assert.equal(isWithinFollowupWindow(Date.parse('2026-12-23T13:59:00Z')), true);
  assert.equal(isWithinFollowupWindow(Date.parse('2026-12-23T14:00:00Z')), false);
  assert.equal(isWithinFollowupWindow(Date.parse('2026-12-22T20:00:00Z')), false);
});

test('evaluateUnpaidFollowup mengirim setelah 30 menit dan menghormati batas', () => {
  const nowMs = Date.parse('2026-12-22T11:00:00Z');
  const fresh = evaluateUnpaidFollowup({ order: order(), record: null, nowMs });
  assert.equal(fresh.action, 'send');
  assert.equal(fresh.attempt, 1);
  assert.equal(fresh.buyerUserId, 1088807354);

  const preview = evaluateUnpaidFollowup({ order: order(), record: null, nowMs, dryRun: true });
  assert.equal(preview.action, 'preview');

  const tooNew = evaluateUnpaidFollowup({ order: order({ create_time: Math.floor((nowMs - 5 * 60 * 1000) / 1000) }), record: null, nowMs });
  assert.equal(tooNew.action, 'skip');
  assert.equal(tooNew.reason, 'too_new');

  const cooldown = evaluateUnpaidFollowup({ order: order(), record: { count: 1, lastSentAt: Math.floor((nowMs - 60 * 60 * 1000) / 1000) }, nowMs });
  assert.equal(cooldown.action, 'skip');
  assert.equal(cooldown.reason, 'cooldown');

  const second = evaluateUnpaidFollowup({
    order: order(),
    record: { count: 1, lastSentAt: Math.floor((nowMs - 7 * 60 * 60 * 1000) / 1000) },
    nowMs,
  });
  assert.equal(second.action, 'send');
  assert.equal(second.attempt, 2);

  const maxed = evaluateUnpaidFollowup({
    order: order(),
    record: { count: 2, lastSentAt: Math.floor((nowMs - 24 * 60 * 60 * 1000) / 1000) },
    nowMs,
  });
  assert.equal(maxed.action, 'skip');
  assert.equal(maxed.reason, 'max_attempts_reached');

  const paid = evaluateUnpaidFollowup({ order: order({ order_status: 'READY_TO_SHIP' }), record: null, nowMs });
  assert.equal(paid.action, 'skip');
  assert.equal(paid.reason, 'not_unpaid');
});

test('buildReminderMessage memakai template kustom dan placeholder', async () => {
  const { applyTemplate } = await import('../src/unpaid-followup.js');
  const msg = buildReminderMessage({
    orderSn: '261222TEST01',
    totalAmount: 150000,
    itemName: 'Kemeja Denim',
    attempt: 1,
    templates: { attempt1: 'Halo {order_sn} total {total} item {item}', attempt2: '' },
  });
  assert.equal(msg, 'Halo 261222TEST01 total Rp150.000 item Kemeja Denim');
  assert.equal(applyTemplate('{order_sn}', { orderSn: 'ABC' }), 'ABC');
});
