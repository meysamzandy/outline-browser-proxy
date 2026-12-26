import assert from 'node:assert/strict';
import test from 'node:test';
import { bypassRules } from '../extension/rules.js';

test('normalizes domain, wildcard, literal IP and CIDR rules', () => {
  assert.deepEqual(bypassRules('Example.IR\r\n*.example.ir\nمثال.ir\n10.0.0.0/8\n[2001:DB8::1]\n2001:db8::/32\n example.ir '), [
    'example.ir', 'example.ir.', '*.example.ir', '*.example.ir.', 'xn--mgbh0fb.ir', 'xn--mgbh0fb.ir.',
    '10.0.0.0/8', '[2001:db8::1]', '2001:db8::/32'
  ]);
  assert.deepEqual(bypassRules('\n\r\n'), []);
});

test('rejects malformed entries and Chrome special rules', () => {
  for (const bad of ['*', '<local>', '<-loopback>', 'https://example.ir', 'example.ir/page', 'example.ir:443',
    'example.ir,evil.ir', '10.0.0.0/33', 'a.ir/24', '300.0.0.1', 'a..ir', '%00', '@example.ir']) {
    assert.throws(() => bypassRules(`ok.ir\n${bad}`), error => error.code === 'invalidRule' && error.line === 2);
  }
});
