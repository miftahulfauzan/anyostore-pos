const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const accordions = fs.readFileSync(path.join(root, 'app', 'reports', 'ReportDetailAccordions.js'), 'utf8');
const css = readAllCss();

test('detail report has mobile-safe table and action styling hooks', () => {
  assert.match(accordions, /report-detail-accordion/);
  for (const selector of [
    '.report-detail-accordion',
    '.report-detail-actions',
    '.has-print-target',
    '.report-detail-table',
  ]) {
    assert.match(css, new RegExp(selector.replace('.', '\\.'), 'g'), selector);
  }
});
