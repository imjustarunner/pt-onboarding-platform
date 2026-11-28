import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PUBLIC_CARE_SLUGS} from '../src/utils/publicCareEntry.js';
const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const nginx=readFileSync(`${dist}/itsco-public.nginx.conf`,'utf8');
for(const slug of PUBLIC_CARE_SLUGS){
 for(const section of ['enroll','make-a-referral']){
  const html=readFileSync(`${dist}/_public-sites/${slug}/${section}.html`,'utf8');
  assert.match(html,/<meta name="referrer" content="no-referrer">/);
  assert.match(html,/<title>(Enroll in services|Make a Referral) \| /);
  if(section==='make-a-referral')assert.match(html,/<meta name="robots" content="noindex,nofollow">/);
  assert.ok(nginx.includes(`try_files /_public-sites/${slug}/${section}.html =404;`));
 }
}
// Duplicate exact locations break Nginx reloads. Ignore maps and nested generic
// regex locations; compare exact paths within each generated server block.
for(const server of nginx.split(/\nserver\s*\{/).slice(1)){
 const exact=[...server.matchAll(/location\s*=\s*(\S+)\s*\{/g)].map(m=>m[1]);
 assert.equal(new Set(exact).size,exact.length,'Duplicate exact Nginx locations in one server block');
}
const sitemap=readFileSync(`${dist}/_public-sites/itsco/sitemap.xml`,'utf8');assert.ok(sitemap.includes('/enroll'));assert.ok(!sitemap.includes('/make-a-referral'));assert.ok(!sitemap.includes('/referral</loc>'));
console.log('PASS: 12 branded care-entry HTML shells, privacy metadata, direct Nginx paths, unique exact locations and enrollment/referral sitemap policy. Nginx binary execution is a separate release check.');
