import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseCNAMEsFile } from '../src/util/cnames.js';

const cnamesFile = target => `/* Header */

var cnames_active = {
  "docs": "${target}"
  /* Footer */
}
`;

test('trims leading whitespace without dropping the GitHub Pages path', () => {
    const cnames = parseCNAMEsFile(cnamesFile(' example.github.io/Project'));
    assert.equal(cnames.docs.target, 'example.github.io/Project');
});

test('trims trailing whitespace before removing a trailing slash', () => {
    const cnames = parseCNAMEsFile(cnamesFile('https://Example.github.io/Project/ \t'));
    assert.equal(cnames.docs.target, 'example.github.io/Project');
});

test('keeps a canonical GitHub Pages target unchanged', () => {
    const target = 'example.github.io/Project';
    const cnames = parseCNAMEsFile(cnamesFile(target));
    assert.equal(cnames.docs.target, target);
});
