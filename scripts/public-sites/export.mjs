import fs from 'node:fs';
import path from 'node:path';
import {
  catalog
} from './catalog.mjs';
const out = path.resolve(process.argv[2] || 'artifacts/public-site-inventory');
fs.mkdirSync(out, {
  recursive: true
});
const rows = catalog();
fs.writeFileSync(path.join(out, 'PUBLIC-URLS.txt'), rows.map(r => r.url).join('\n') + '\n');
fs.writeFileSync(path.join(out, 'PUBLIC-URLS.json'), JSON.stringify({
  scope: 'Known public page routes and registered hosted tenant surfaces. Dynamic job/provider pages must also be discovered; private/tokenized routes are excluded.',
  generatedAt: new Date().toISOString(),
  pages: rows
}, null, 2) + '\n');
console.log(`Exported ${rows.length} known public page URLs.`);

