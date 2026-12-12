export const jobConfiguration = new Set([
  'NODE_ENV', 'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_CONNECTION_LIMIT', 'DB_MAX_PREPARED_STATEMENTS',
  'CLINICAL_DB_HOST', 'CLINICAL_DB_PORT', 'CLINICAL_DB_NAME', 'CLINICAL_DB_USER', 'CLINICAL_DB_CONNECTION_LIMIT',
  'CLINICAL_DB_MAX_PREPARED_STATEMENTS', 'GCS_PROJECT_ID', 'PTONBOARDFILES', 'REFERRAL_KMS_KEY', 'DOCUMENTS_KMS_KEY',
  'GOOGLE_CLOUD_PROJECT', 'CLIENT_CHAT_ENCRYPTION_KEY_ID', 'FAMILY_BILLING_ENCRYPTION_KEY_ID',
  'CLAIM_MD_ACCOUNT_ID', 'CLAIM_MD_AGENCY_IDS', 'CLAIM_MD_MODE'
]);
// gcloud projections are applied after --flatten. Only these known noncredential
// fields are allowed to request values. All other environment data is names/references.
export function jobSourceEnvironment(call, revision, region, wanted) {
  const env = 'spec.containers.env';
  const flatten = '--flatten=spec.containers[].env[]';
  const meta = call(['run', 'revisions', 'describe', revision, '--region=' + region, flatten],
    `json(${env}.name,${env}.valueFrom.secretKeyRef)`).map(row => row.spec.containers.env);
  const entries = meta.filter(entry => wanted.test(entry.name));
  const readable = new Set([...jobConfiguration, 'APP_BUILD_ID', 'PRIVATE_PACKET_SCAN_JOB', 'WORKSPACE_EMAIL_RELAY_URL']);
  const plain = entries.filter(entry => !entry.valueFrom && readable.has(entry.name));
  if (plain.length) {
    const names = plain.map(entry => env + '.name=' + entry.name).join(' OR ');
    const rows = call(['run', 'revisions', 'list', '--service=onboarding-backend', '--region=' + region, flatten,
      `--filter=metadata.name=${revision} AND (${names})`], `json(${env}.name,${env}.value)`);
    const values = new Map(rows.map(row => [row.spec.containers.env.name, row.spec.containers.env.value]));
    for (const entry of plain) {
      if (typeof values.get(entry.name) !== 'string') throw new Error('Incomplete public job configuration');
      entry.value = values.get(entry.name);
    }
  }
  return entries;
}
