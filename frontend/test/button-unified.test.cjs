const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const frontendDir = path.join(__dirname, '..');

test('web action buttons share unified 14px radius, 44px min-height, and --action-bg styling', () => {
  const css = readAllCss();
  assert.match(
    css,
    /\.app-main \.button-link,[\s\S]*?\.app-main button\[type="submit"\],[\s\S]*?\.app-main button\.secondary,[\s\S]*?\.app-main button\.button-secondary,[\s\S]*?\.app-main \.tabs > button,[\s\S]*?\.app-main \.transfer-view-tabs > button,[\s\S]*?\.app-main \.quantity-dialog-actions > button,[\s\S]*?min-height:\s*44px;[\s\S]*?border-radius:\s*14px;[\s\S]*?font-weight:\s*700;/,
  );
  assert.match(
    css,
    /\.app-main \.button-link,[\s\S]*?background:\s*var\(--action-bg/,
  );
  assert.match(
    css,
    /\.app-main \.secondary,\s*\.app-main \.button-secondary,\s*\.app-main \.button-link\.secondary/,
  );
});
