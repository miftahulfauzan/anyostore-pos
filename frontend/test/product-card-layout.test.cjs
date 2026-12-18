const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'app');
const css = readAllCss();
const page = fs.readFileSync(path.join(root, 'products/page.js'), 'utf8');
const rules = (selector) => [...css.matchAll(new RegExp(`${selector}\\s*\\{([^}]+)\\}`, 'g'))].map((match) => match[1]);

test('product cards expose dedicated identity, inventory, and rack layout hooks', () => {
  assert.match(page, /className="product-row product-card"/);
  assert.match(page, /className="product-description product-card__content"/);
  assert.match(page, /className="product-card__identity"/);
  assert.match(page, /className="product-card__inventory"/);
  assert.match(page, /className="product-rack-locations product-card__locations"/);
});

test('desktop grid cards keep a compact fixed width and consistent padding', () => {
  const cardRules = rules('\\.product-list\\.grid-view \\.product-card');
  const gridRules = rules('\\.product-list\\.grid-view');
  assert.ok(cardRules.some((card) => /padding:\s*12px/.test(card)));
  assert.ok(cardRules.some((card) => /display:\s*grid/.test(card)));
  assert.ok(gridRules.some((grid) => /grid-template-columns:\s*repeat\(auto-fill,\s*230px\)/.test(grid)));
  assert.ok(gridRules.some((grid) => /gap:\s*12px/.test(grid)));
});

test('product card controls stay in a fixed, single row and rack badge aligns left', () => {
  const actionRules = rules('\\.product-list\\.grid-view \\.product-card \\.product-actions');
  const iconRules = rules('\\.product-list\\.grid-view \\.product-card \\.icon-action');
  const rackRules = rules('\\.product-list\\.grid-view \\.product-card__locations');
  assert.ok(actionRules.some((actions) => /display:\s*grid/.test(actions)));
  assert.ok(actionRules.some((actions) => /grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/.test(actions)));
  assert.ok(actionRules.some((actions) => /gap:\s*5px/.test(actions)));
  assert.ok(iconRules.some((icons) => /width:\s*100%/.test(icons) && /height:\s*34px/.test(icons)));
  assert.ok(rackRules.some((rack) => /display:\s*flex/.test(rack)));
  assert.ok(rackRules.some((rack) => /align-items:\s*center/.test(rack)));
});

test('inventory summary sits on one balanced row without excess height', () => {
  const inventoryRules = rules('\\.product-list\\.grid-view \\.product-card__inventory');
  const base = inventoryRules.find((rule) => /display:\s*flex/.test(rule)) || '';
  assert.match(base, /display:\s*flex/);
  assert.match(base, /justify-content:\s*space-between/);
  assert.match(base, /border-top:\s*1px solid var\(--border\)/);
  assert.match(base, /padding-top:\s*8px/);
});

test('product card omits SKU and renders variant color dots', () => {
  assert.doesNotMatch(page, /Tanpa SKU/);
  assert.match(page, /className="variant-dot"/);
  assert.match(css, /\.variant-dot\s*\{/);
});

test('products without variants still render a dominant color dot from primary photo', () => {
  const landing = fs.readFileSync(path.join(root, 'LandingClient.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'catalog', 'CatalogProductCard.js'), 'utf8');
  assert.match(page, /dominantImageColor/);
  assert.match(page, /Tanpa varian/);
  assert.match(landing, /primarySwatchKey/);
  assert.match(landing, /Warna utama produk/);
});

test('touch layouts restore full-size action targets and avoid card overflow', () => {
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*?\.product-list\.grid-view\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*?\.product-list\.grid-view \.product-card \.icon-action\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px/);
  assert.match(css, /@media \(pointer: coarse\) and \(min-width: 701px\)[\s\S]*?\.product-list\.grid-view\s*\{\s*grid-template-columns:\s*repeat\(auto-fill,\s*260px\)/);
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*?\.product-list\.grid-view \.product-card__inventory\s*\{[^}]*display:\s*grid !important;/);
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*?\.product-list\.grid-view \.product-card__inventory > strong\s*\{[^}]*white-space:\s*nowrap;/);
});
