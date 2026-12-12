import fs from 'node:fs';
import {
  spawnSync
} from 'node:child_process';
// Native Cloud Monitoring owns email transport. No agency SMTP aliases,
// application identities, credentials or private page text are involved here.
const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const project = process.argv[3];
if (!/^[a-z][a-z0-9-]{4,62}$/.test(project || '')) throw Error(
  'A configured monitoring project is required.');
const payload = {
  event: 'public_site_availability',
  ok: report.ok === true,
  checkedAt: report.checkedAt,
  checked: report.checked || 0,
  failed: report.failed || 0,
  runUrl: process.env.GITHUB_RUN_ID ?
    `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` :
    null,
  failedPages: (report.failures || []).map(r => {
    const u = new URL(r.url);
    return u.origin + u.pathname;
  }).slice(0, 50)
};
const result = spawnSync('gcloud', ['logging', 'write', 'public-site-availability', JSON.stringify(
    payload), '--payload-type=json', '--severity=' + (payload.ok ? 'INFO' : 'ERROR'), '--project=' +
  project
], {
  stdio: 'inherit'
});
if (result.status !== 0) process.exitCode = 1;

