import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Print only the source SHA of the requested backend revision.
export function revisionBuild(revision, read = execFileSync) {
  if (!/^onboarding-backend-[a-z0-9-]+$/.test(revision)) throw new Error('Invalid backend revision');
  const field = 'spec.containers.env';
  try {
    const rows = JSON.parse(read('gcloud', ['run','revisions','list','--service=onboarding-backend',
      '--project=ptonboard-dev','--region=us-west3','--flatten=spec.containers[].env[]',
      `--filter=metadata.name=${revision} AND ${field}.name=APP_BUILD_ID`,
      `--format=json(metadata.name,${field}.name,${field}.value)`], {
      encoding:'utf8', stdio:['ignore','pipe','pipe'],
      env:{...process.env, CLOUDSDK_CORE_DISABLE_FILE_LOGGING:'true', CLOUDSDK_CORE_LOG_HTTP:'false'}
    }));
    if (rows.length === 1 && rows[0].metadata.name === revision) {
      const entry = rows[0].spec.containers.env;
      if (entry.name === 'APP_BUILD_ID' && typeof entry.value === 'string' && /^[a-f0-9]{40}$/.test(entry.value)) return entry.value;
    }
  } catch {
    // SDK errors and JSON parsing diagnostics can include the input.
  }
  throw new Error('Unable to verify the revision build ID');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(revisionBuild(process.argv[2])); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
