const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const globalsCss = fs.readFileSync(
  path.join(__dirname, '..', 'app', 'globals.css'),
  'utf8',
);

test('dark mode token block uses :root.dark so later :root blocks cannot override dark surfaces', () => {
  assert.match(globalsCss, /:root\.dark\s*\{[^}]*--ui-surface:\s*var\(--card\)/s);
  assert.match(globalsCss, /:root\.dark\s*\{[^}]*--surface-primary:\s*#1e293b/s);
  assert.match(globalsCss, /:root\.dark\s*\{[^}]*--action-bg:\s*#2e5d8f/s);
});

test('dark mode data-theme selectors target html.dark[data-theme]', () => {
  assert.match(globalsCss, /html\.dark\[data-theme/);
});

test('dark mode defines overrides for shared surfaces, messages, and inactive tabs', () => {
  assert.match(globalsCss, /\.dark\s+\.workspace,\s*\.dark\s+\.pos-workspace/);
  assert.match(globalsCss, /\.dark\s+\.message:not\(\.success\)/);
  assert.match(globalsCss, /\.dark\s+\.message\.success/);
  assert.match(globalsCss, /\.dark\s+\.tabs\s+button:not\(\.active\)/);
});
