// Print the reviewed SQL for the delivery owner. This tool has no database connection.
import { readFile } from 'node:fs/promises';

const mode = process.argv[2];
if (!['--counts', '--view-definitions', '--view-counts'].includes(mode) || process.argv.length !== 3) {
  console.error('Choose --counts, --view-definitions or --view-counts.');
  process.exit(2);
}
const reports = [
  ['onboarding_stage_clinical', 'reporting_aqc29_visit_claim_v1', 'aqc29BillingImpact.sql'],
  ['onboarding_stage_clinical', 'reporting_aqc29_signed_intake_v1', 'aqc29SignedIntakeImpact.sql'],
  ['onboarding_stage', 'reporting_aqc29_attendance_v1', 'aqc29AttendanceImpact.sql']
];
if (mode !== '--view-definitions') console.log('SET SESSION MAX_EXECUTION_TIME=60000;\nSTART TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY;');
for (const [schema, view, file] of reports) {
  console.log(`USE \`${schema}\`;`);
  if (mode === '--view-counts') {
    console.log(`SELECT * FROM \`${view}\`;`);
    continue;
  }
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  if (mode === '--view-definitions') console.log(`CREATE SQL SECURITY DEFINER VIEW \`${view}\` AS`);
  console.log(source.trim());
}
if (mode !== '--view-definitions') console.log('ROLLBACK;');
