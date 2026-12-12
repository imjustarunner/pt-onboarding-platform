import fs from 'node:fs';
import path from 'node:path';
import {
  catalog,
  tenantSurfaces
} from './catalog.mjs';
import {
  discoverPublicRecords
} from './monitor.mjs';
const out = path.resolve(process.argv[2] || 'artifacts/public-site-inventory');
fs.mkdirSync(out, {
  recursive: true
});
const found = await discoverPublicRecords(tenantSurfaces);
const rows = [...new Map([...catalog(), ...found.pages].map(r => [r.url, r])).values()].sort((a, b) => a
  .url.localeCompare(b.url));
fs.writeFileSync(path.join(out, 'PUBLIC-URLS-WITH-RECORDS.txt'), rows.map(r => r.url).join('\n') + '\n');
fs.writeFileSync(path.join(out, 'PUBLIC-DISCOVERY.json'), JSON.stringify({
  checkedAt: new Date().toISOString(),
  staticPages: catalog().length,
  discoveredPublishedRecords: found.pages.length,
  totalUrls: rows.length,
  discoveryChecks: found.checks
}, null, 2) + '\n');
console.log(JSON.stringify({
  total: rows.length,
  publishedRecordUrls: found.pages.length,
  discoveryFailures: found.checks.filter(c => c.status !== 'PASS').length
}));
if (found.checks.some(c => c.status !== 'PASS')) process.exitCode = 1;

