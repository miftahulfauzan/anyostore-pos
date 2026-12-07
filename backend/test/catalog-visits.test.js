const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

Object.assign(process.env, {
  DB_HOST: 'test',
  DB_USER: 'test',
  DB_PASSWORD: 'test',
  DB_NAME: 'test',
  JWT_SECRET: 'test',
  JWT_REFRESH_SECRET: 'test',
});

const db = require('../src/db');
const { classifyTrafficSource } = require('../src/traffic-source');
const publicRouter = require('../src/routes/public');
const reportsRouter = require('../src/routes/reports');

function findRouteHandler(router, method, routePath) {
  const layer = router.stack.find(
    (entry) => entry.route && entry.route.path === routePath && entry.route.methods[method]
  );
  if (!layer) throw new Error(`Route ${method.toUpperCase()} ${routePath} tidak ditemukan`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function invokeHandler(handler, req) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
    };
    Promise.resolve(handler(req, res, reject)).catch(reject);
  });
}

test('migrasi catalog_visits dan catalog_traffic_sources tersedia', () => {
  const visitsSql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '20261207_catalog_visits.sql'), 'utf8');
  const trafficSql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '20261207_catalog_traffic_sources.sql'), 'utf8');
  assert.match(visitsSql, /CREATE TABLE IF NOT EXISTS catalog_visit_daily/);
  assert.match(visitsSql, /CREATE TABLE IF NOT EXISTS catalog_product_views/);
  assert.match(trafficSql, /CREATE TABLE IF NOT EXISTS catalog_traffic_sources/);
});

test('classifyTrafficSource mengenali UTM, Google, sosmed, Link Bio, dan Direct', () => {
  assert.deepEqual(
    classifyTrafficSource({ utmSource: 'wa', utmMedium: 'bio', referrer: '' }),
    { source: 'WhatsApp', medium: 'bio', referrer_host: '' }
  );
  assert.deepEqual(
    classifyTrafficSource({ referrer: 'https://www.google.co.id/search?q=denim' }),
    { source: 'Google', medium: 'organic', referrer_host: 'google.co.id' }
  );
  assert.deepEqual(
    classifyTrafficSource({ referrer: 'https://l.instagram.com/' }),
    { source: 'Instagram', medium: 'social', referrer_host: 'l.instagram.com' }
  );
  assert.deepEqual(
    classifyTrafficSource({ referrer: 'https://anyostore.id/link/grosir' }),
    { source: 'Link Bio', medium: 'internal', referrer_host: 'anyostore.id' }
  );
  assert.deepEqual(
    classifyTrafficSource({ referrer: '' }),
    { source: 'Direct / Langsung', medium: 'direct', referrer_host: '' }
  );
});

test('POST /api/public/visits memvalidasi site dan mencatat visit harian, traffic source, dan produk', async (t) => {
  const queries = [];
  const origExecute = db.execute;
  db.execute = async (sql, params) => {
    queries.push({ sql, params });
    return [{ affectedRows: 1 }];
  };
  t.after(() => { db.execute = origExecute; });

  const handler = findRouteHandler(publicRouter, 'post', '/visits');

  const bad = await invokeHandler(handler, { body: { site: 'lainnya' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.success, false);

  const ok = await invokeHandler(handler, {
    body: {
      site: 'grosir',
      product_id: 42,
      product_name: 'Rok Denim',
      referrer: 'https://www.tiktok.com/@anyostore',
    },
    get: () => 'grosir.anyostore.id',
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.success, true);
  assert.equal(queries.length, 3);
  assert.match(queries[0].sql, /INSERT INTO catalog_visit_daily/);
  assert.match(queries[1].sql, /INSERT INTO catalog_traffic_sources/);
  assert.equal(queries[1].params[2], 'TikTok');
  assert.match(queries[2].sql, /INSERT INTO catalog_product_views/);
  assert.equal(queries[2].params[1], 42);
});

test('GET /api/reports/catalog-visits mengembalikan ringkasan, harian, produk, dan sumber traffic', async (t) => {
  const origExecute = db.execute;
  db.execute = async (sql) => {
    if (sql.includes('FROM catalog_visit_daily WHERE visit_date BETWEEN')) {
      return [[
        { site: 'grosir', visit_date: new Date('2026-12-06T00:00:00+07:00'), views: 12 },
        { site: 'reseller', visit_date: new Date('2026-12-07T00:00:00+07:00'), views: 5 },
      ]];
    }
    if (sql.includes('GROUP BY site') && sql.includes('visit_date = ?')) {
      return [[{ site: 'reseller', total: 5 }]];
    }
    if (sql.includes('FROM catalog_visit_daily GROUP BY site')) {
      return [[{ site: 'grosir', total: 100 }, { site: 'reseller', total: 40 }]];
    }
    if (sql.includes('FROM catalog_product_views')) {
      return [[{ product_id: 7, product_name: 'Jaket Denim', views: 9, last_viewed_at: '2026-12-07 06:00:00' }]];
    }
    if (sql.includes('FROM catalog_traffic_sources')) {
      return [[
        { site: 'grosir', source: 'Google', medium: 'organic', views: 8 },
        { site: 'reseller', source: 'Instagram', medium: 'social', views: 5 },
      ]];
    }
    return [[]];
  };
  t.after(() => { db.execute = origExecute; });

  const handler = findRouteHandler(reportsRouter, 'get', '/catalog-visits');
  const res = await invokeHandler(handler, {
    query: { start: '2026-12-05', end: '2026-12-07' },
    user: { id: 1, role: 'owner', branch_id: 1 },
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(res.body.data.period, { grosir: 12, reseller: 5, total: 17 });
  assert.deepEqual(res.body.data.all_time, { grosir: 100, reseller: 40, total: 140 });
  assert.equal(res.body.data.daily.length, 3);
  assert.equal(res.body.data.top_products.grosir[0].product_name, 'Jaket Denim');
  assert.deepEqual(res.body.data.traffic_sources.grosir, [{ source: 'Google', medium: 'organic', views: 8 }]);
  assert.deepEqual(res.body.data.traffic_sources.reseller, [{ source: 'Instagram', medium: 'social', views: 5 }]);
});
