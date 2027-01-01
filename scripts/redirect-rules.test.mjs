import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRedirects } from '../src/lib/redirect-rules.mjs';

test('preserves temporary redirects and still compacts permanent ones', () => {
  const temporary = Array.from({ length: 6 }, (_, i) => '/old/page-' + i + ' /target 302');
  const permanent = Array.from({ length: 6 }, (_, i) => '/legacy/page-' + i + ' /target 301');
  const { text, stats } = buildRedirects([...temporary, ...permanent].join('\n'), {}, 'nonexistent-test-output');
  for (const line of temporary) assert.ok(text.includes(line));
  assert.ok(text.includes('/legacy/* /target 301'));
  assert.equal(stats.dynamic, 1);
});
