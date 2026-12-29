import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../index.js', import.meta.url));

const validate = (t, entry, ...args) => {
    const dir = mkdtempSync(join(tmpdir(), 'js-org-'));
    t.after(() => rmSync(dir, { recursive: true }));
    const file = join(dir, 'cnames_active.js');
    const content = `/* Header */\n\nvar cnames_active = {\n  ${entry}\n  /* Footer */\n}\n`;
    writeFileSync(file, content);
    const result = spawnSync(process.execPath, [cli, '--validate', file, ...args], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: dir },
    });
    assert.equal(readFileSync(file, 'utf8'), content);
    return result;
};

test('rejects a CNAME pointing to itself and annotates its line', t => {
    const result = validate(t, '"test": "test.js.org"');
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=4::.*test\.js\.org.*cannot point to itself/);
});

test('--fix leaves a normalized self-reference untouched', t => {
    const result = validate(t, '"Docs.Test.js.org": " HTTPS://DOCS.TEST.js.org/path/ " // noCF', '--fix');
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /Line 4: .*docs\.test\.js\.org.*cannot point to itself/);
});

test('reports each self-reference, including the zone apex and absolute names', t => {
    const result = validate(t, '"": "js.org",\n  "Test.js.org.": "test.js.org."');
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=4::.*'js\.org' cannot point to itself/);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=5::.*'test\.js\.org' cannot point to itself/);
});

test('allows a different js.org hostname', t => {
    const result = validate(t, '"test": "other.test.js.org"');
    assert.equal(result.status, 0, result.stderr);
});
