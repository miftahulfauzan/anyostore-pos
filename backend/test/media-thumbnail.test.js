const test = require('node:test');
const assert = require('node:assert/strict');
const { serveThumbnail } = require('../src/media-thumbnail');

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    set(h) { Object.assign(this.headers, h); return this; },
    status(c) { this.statusCode = c; return this; },
    end() { this.ended = true; return this; },
    sendFile(p) { this.sentFile = p; return this; },
  };
}

test('serveThumbnail skips non-GET/HEAD requests', async () => {
  let calledNext = false;
  await serveThumbnail({ method: 'POST', path: '/products/a.jpg', query: { w: '480' } }, makeRes(), () => { calledNext = true; });
  assert.equal(calledNext, true);
});

test('serveThumbnail skips disallowed widths', async () => {
  let calledNext = false;
  await serveThumbnail({ method: 'GET', path: '/products/a.jpg', query: { w: '999' } }, makeRes(), () => { calledNext = true; });
  assert.equal(calledNext, true);
});

test('serveThumbnail skips traversal and non-image paths', async () => {
  for (const reqPath of ['/../secret.jpg', '/_thumbs/480/a.jpg', '/products/video.mp4']) {
    let calledNext = false;
    await serveThumbnail({ method: 'GET', path: reqPath, query: { w: '480' } }, makeRes(), () => { calledNext = true; });
    assert.equal(calledNext, true, `expected next() for ${reqPath}`);
  }
});
