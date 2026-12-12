import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  verifyBuiltAssets
} from './verify-built-assets.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'public-assets-test-'));
  t.after(() => fs.rmSync(root, {
    recursive: true,
    force: true
  }));
  fs.mkdirSync(path.join(root, 'assets'));
  return root;
}

function put(root, name, text = '') {
  fs.mkdirSync(path.dirname(path.join(root, name)), {
    recursive: true
  });
  fs.writeFileSync(path.join(root, name), text);
}
test('rejects an old public HTML shell even when the main app index is current', t => {
  const r = fixture(t);
  put(r, 'index.html', '<script src="/assets/main-22222222.js"></script>');
  put(r, 'assets/main-22222222.js');
  put(r, '_public-sites/itsco/careers.html', '<script src="/assets/main-11111111.js"></script>');
  const result = verifyBuiltAssets(r);
  assert.equal(result.ok, false);
  assert.ok(result.failures.some(f => f.file === '_public-sites/itsco/careers.html' && f
    .reference === '/assets/main-11111111.js'));
});
test('checks missing lazy modules and preloaded CSS in Vite dependency maps', t => {
  const r = fixture(t);
  put(r, 'index.html', '<script src="/assets/main-22222222.js"></script>');
  put(r, 'assets/main-22222222.js',
    'const deps=["assets/PublicCareersView-11111111.js","assets/NoteView-22222222.css"];import("./Providers-33333333.js");'
    );
  assert.equal(verifyBuiltAssets(r).failures.length, 3);
});
test('accepts complete public HTML and module graphs, ignoring external/CDN links', t => {
  const r = fixture(t);
  put(r, 'index.html',
    '<link href="https://fonts.example/fonts.css"><script src="/assets/main-22222222.js?x=1"></script>'
    );
  put(r, 'assets/main-22222222.js', 'import("./Careers-11111111.js");');
  put(r, 'assets/Careers-11111111.js');
  assert.equal(verifyBuiltAssets(r).ok, true);
});
test('does not let URL escapes resolve outside the build', t => {
  const r = fixture(t);
  put(r, 'index.html', '<script src="/../../private.js"></script>');
  assert.equal(verifyBuiltAssets(r).ok, false);
});
test('rejects an empty build instead of reporting a vacuous pass', t => assert.throws(() =>
  verifyBuiltAssets(fixture(t)), /No HTML/));

test('rejects mixed public HTML even if old assets have been retained', t => {
  const r = fixture(t);
  put(r, 'index.html', '<script src="/assets/main-22222222.js"></script>');
  put(r, 'assets/main-22222222.js');
  put(r, 'assets/main-11111111.js');
  put(r, '_public-sites/itsco/careers.html', '<script src="/assets/main-11111111.js"></script>');
  assert.ok(verifyBuiltAssets(r).failures.some(f => f.reason?.includes('different main build')));
});

