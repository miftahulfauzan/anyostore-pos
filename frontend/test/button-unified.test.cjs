const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const frontendDir = path.join(__dirname, '..');

test('web action buttons share unified 14px radius, 44px min-height, and --action-bg styling', () => {
  const css = fs.readFileSync(path.join(frontendDir, 'app/globals.css'), 'utf8');
  assert.match(
    css,
    /\.app-main \.button-link,[\s\S]*?\.app-main button\[type="submit"\],[\s\S]*?min-height:\s*44px;[\s\S]*?border-radius:\s*14px;[\s\S]*?font-weight:\s*700;/,
  );
  assert.match(
    css,
    /\.app-main \.button-link,[\s\S]*?background:\s*var\(--action-bg/,
  );
});
