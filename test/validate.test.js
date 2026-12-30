import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../index.js', import.meta.url));

const wrap = entries => `/* Header */\n\nvar cnames_active = {\n  ${entries}\n  /* Footer */\n}\n`;

const run = (t, content, { fix = false, actions = true, expected = content } = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'js-org-'));
    t.after(() => rmSync(dir, { recursive: true }));
    const file = join(dir, 'cnames_active.js');
    writeFileSync(file, content);
    const result = spawnSync(process.execPath, [cli, '--validate', file, ...(fix ? ['--fix'] : [])], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_ACTIONS: actions ? 'true' : '', GITHUB_WORKSPACE: actions ? dir : '' },
    });
    assert.ifError(result.error);
    assert.equal(readFileSync(file, 'utf8'), expected);
    return result;
};

test('accepts a sorted file with canonical entries and both comment blocks', t => {
    const result = run(t, wrap('"a": "a.example",\n  "b": "b.example" // noCF'));
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /::(warning|error)/);
});

test('reports the expected and actual formatting without changing the file', t => {
    const result = run(t, wrap('"FOO": "EXAMPLE.COM",'));
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=4::Expected: .*"foo": "example.com".*%0A.*Found: .*"FOO": "EXAMPLE.COM",/);
});

test('reports out-of-order entries and --fix sorts them without losing comments', t => {
    const input = wrap('"z": "z.example",\n  "a": "a.example", // noCF keep\n  "zz": "zz.example"');
    const expected = wrap('"a": "a.example", // noCF keep\n  "z": "z.example",\n  "zz": "zz.example"');
    const result = run(t, input);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::error .*Expected no line/);
    assert.match(result.stdout, /::error .*Expected to find/);
    assert.equal(run(t, input, { fix: true, expected }).status, 0);
    assert.equal(run(t, expected).status, 0);
});

for (const [rule, input, expected] of [
    ['quotes, casing, trailing dots and js.org suffix', "'Foo.js.org.': ' Bar.Example. '", '"foo": "bar.example"'],
    ['protocol, paths and trailing slashes', '"Foo.": " http://EXAMPLE.COM/path/// "', '"foo": "example.com"'],
    ['protocol-relative URL and noCF spelling', '"foo": "//Example.COM/" //nocf note', '"foo": "example.com" // noCF note'],
    ['GitHub repository URL', '"foo": "https://GitHub.com/Owner/MyProject/"', '"foo": "owner.github.io/MyProject"'],
    ['GitHub Pages project case', '"foo": "OWNER.github.io/MyProject"', '"foo": "owner.github.io/MyProject"'],
    ['nested GitHub Pages paths', '"foo": "owner.github.io/Project/docs"', '"foo": "owner.github.io"'],
    ['Vercel app target', '"foo": "project.vercel.app"', '"foo": "cname.vercel-dns.com" // noCF'],
    ['Vercel DNS target', '"foo": "abc.vercel-dns-123.com"', '"foo": "cname.vercel-dns.com" // noCF'],
    ['noCF on the canonical Vercel target', '"foo": "cname.vercel-dns.com"', '"foo": "cname.vercel-dns.com" // noCF'],
    ['Netlify domain', '"foo": "site.netlify.com"', '"foo": "site.netlify.app"'],
    ['noCF on nested subdomains', '"a.b": "example.com"', '"a.b": "example.com" // noCF'],
    ['existing noCF reason on a nested name', '"a.b": "EXAMPLE.COM" // noCF manual', '"a.b": "example.com" // noCF manual'],
]) {
    test(`--fix normalizes ${rule}`, t => {
        const result = run(t, wrap(input), { fix: true, expected: wrap(expected) });
        assert.equal(result.status, 0, result.stderr);
    });
}

test('warns on malformed entries and reports their source line', t => {
    const result = run(t, wrap('"ok": "example.com"\n  not an entry'));
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::warning file=cnames_active\.js,line=5::Failed to parse/);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=5::Expected no line/);
});

for (const [part, input, message] of [
    ['declaration', '/* Header */\n', /Could not locate the var declaration/],
    ['closing block', '/* Header */\n\nvar cnames_active = {\n}\n', /Could not locate the closing comment/],
    ['header', wrap('"a": "example.com"').replace('/* Header */', ''), /Could not locate top & bottom comment blocks/],
]) {
    test(`--fix leaves files missing the ${part} untouched`, t => {
        const result = run(t, input, { fix: true });
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stdout, message);
    });
}

test('reports self-references before duplicate keys can overwrite them outside Actions', t => {
    const result = run(t, wrap('"a": "a.js.org",\n  "a": "other.example"'), { actions: false });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /Line 4: .*cannot point to itself/);
    assert.doesNotMatch(result.stdout, /::error/);
});

test('rejects a CNAME pointing to itself and annotates its line', t => {
    const result = run(t, wrap('"test": "test.js.org"'));
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=4::.*test\.js\.org.*cannot point to itself/);
});

test('--fix leaves a normalized self-reference untouched', t => {
    const result = run(t, wrap('"Docs.Test.js.org": " HTTPS://DOCS.TEST.js.org/path/ " // noCF'), { fix: true });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /Line 4: .*docs\.test\.js\.org.*cannot point to itself/);
});

test('reports each self-reference, including the zone apex and absolute names', t => {
    const result = run(t, wrap('"": "js.org",\n  "Test.js.org.": "test.js.org."'));
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=4::.*'js\.org' cannot point to itself/);
    assert.match(result.stdout, /::error file=cnames_active\.js,line=5::.*'test\.js\.org' cannot point to itself/);
});

test('allows a different js.org hostname', t => {
    const result = run(t, wrap('"test": "other.test.js.org"'));
    assert.equal(result.status, 0, result.stderr);
});
