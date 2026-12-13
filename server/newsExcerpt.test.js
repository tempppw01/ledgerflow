import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchNewsExcerpt, parseNewsExcerpt } from './newsExcerpt.js';

test('only extracts article paragraphs and keeps excerpts short', () => {
  assert.equal(
    parseNewsExcerpt(
      '<p>outside</p><div id="ContentBody"><p>甲<a>乙</a><script>skip</script></p><p>丙</p></div>'
    ),
    '甲乙 丙'
  );
  const prefix = '新'.repeat(168) + '。';
  assert.equal(
    parseNewsExcerpt(
      `<div class="news-content article-content"><p>${prefix}</p><p>${'文'.repeat(120)}</p></div>`
    ),
    prefix
  );
  assert.equal(parseNewsExcerpt('<p>no article</p>'), '');
});

test('rejects unsupported IDs and reuses the selected article', async (t) => {
  const request = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('<div id="ContentBody"><p>原文</p></div>')
  );
  assert.equal(await fetchNewsExcerpt('invalid'), '');
  assert.equal(await fetchNewsExcerpt('202612133954381525'), '原文');
  assert.equal(await fetchNewsExcerpt('202612133954381525'), '原文');
  assert.equal(request.mock.callCount(), 1);
});
