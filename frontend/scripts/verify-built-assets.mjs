import fs from 'node:fs';
import path from 'node:path';
import {
  fileURLToPath
} from 'node:url';
const hashed = /^[\w.-]+-[\w-]{8}\.(?:m?js|css)$/;
export function localReferences(text, file) {
  const refs = new Set();
  if (file.endsWith('.html'))
    for (const match of text.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi))
      if (/\.(?:m?js|css)(?:[?#]|$)/.test(match[1])) refs.add(match[1]);
  if (/\.(?:m?js|css)$/.test(file)) {
    // Vite's module map includes lazy imports and their CSS, not only import().
    for (const match of text.matchAll(/["']((?:\/?assets\/|\.\/|\.\.\/)[^"'\s]+\.(?:m?js|css))["']/g))
      if (hashed.test(path.basename(match[1]))) refs.add(match[1]);
  }
  return [...refs].filter(ref => !ref.startsWith('//') && !/^[a-z][\w+.-]*:/i.test(ref));
}
export function verifyBuiltAssets(directory) {
  const root = path.resolve(directory),
    failures = [];
  let html = 0,
    modules = 0;
  const index = path.join(root, 'index.html');
  const expectedMain = fs.existsSync(index) ? localReferences(fs.readFileSync(index, 'utf8'),
    'index.html').find(ref => /^\/assets\/main-[\w-]{8}\.js$/.test(ref)) : null;

  function walk(folder) {
    for (const entry of fs.readdirSync(folder, {
        withFileTypes: true
      })) {
      const file = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) throw Error('Build output must not contain symbolic links.');
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && (/\.html$/.test(file) || hashed.test(entry.name))) {
        const relative = path.relative(root, file).split(path.sep).join('/');
        if (file.endsWith('.html')) html++;
        else modules++;
        const text = fs.readFileSync(file, 'utf8');
        for (const ref of localReferences(text, relative)) {
          if (file.endsWith('.html') && expectedMain && /^\/assets\/main-[\w-]{8}\.js$/.test(ref) &&
            ref !== expectedMain) failures.push({
            file: relative,
            reference: ref,
            reason: 'Public SPA HTML names a different main build than index.html.'
          });
          const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
          const target = clean.startsWith('/') ? path.resolve(root, '.' + clean) : clean.startsWith(
            'assets/') ? path.resolve(root, clean) : path.resolve(path.dirname(file), clean);
          if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target)
            .isFile()) failures.push({
            file: relative,
            reference: ref
          });
        }
      }
    }
  }
  walk(root);
  if (!html) throw Error('No HTML entry pages found; refusing an empty build validation.');
  return {
    ok: failures.length === 0,
    html,
    modules,
    failures
  };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const result = verifyBuiltAssets(process.argv[2] || fileURLToPath(new URL('../dist', import.meta
      .url)));
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

