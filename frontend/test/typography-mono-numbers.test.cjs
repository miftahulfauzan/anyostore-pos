const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const frontendDir = path.join(__dirname, '..');

test('layout loads Plus Jakarta Sans and IBM Plex Mono', () => {
  const layout = fs.readFileSync(path.join(frontendDir, 'app/layout.js'), 'utf8');
  assert.match(layout, /Plus\+Jakarta\+Sans/);
  assert.match(layout, /IBM\+Plex\+Mono/);
});

test('globals.css uses Plus Jakarta Sans at :root and IBM Plex Mono with tabular-nums for numeric metrics', () => {
  const css = readAllCss();
  assert.match(css, /:root\s*\{[^}]*font-family:\s*"Plus Jakarta Sans"/);
  assert.match(css, /--font-mono:\s*"IBM Plex Mono"/);
  assert.match(css, /\.font-mono-num[\s\S]*font-family:\s*var\(--font-mono[\s\S]*font-variant-numeric:\s*tabular-nums/);
});
