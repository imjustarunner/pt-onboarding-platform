import delivery from './vitest.clinical-integrity-package-05.config.js';
import progress from './vitest.full-progress-session.config.js';
import narriva from './vitest.narriva-risk.config.js';
import dates from './vitest.progress-note-date-mysql.config.js';
import staff from './vitest.appointment-staff-tools.config.js';

const suites = [delivery, progress, narriva, dates, staff];
export default {
  ...progress,
  test: {
    ...delivery.test,
    hookTimeout: 60000,
    include: [...new Set([...suites.flatMap(suite => suite.test.include),
      'src/services/__tests__/reviewedIntakeCoverage.test.js','src/routes/__tests__/reviewedIntakeAutomation.test.js','src/services/__tests__/reviewedIntakeRepairExecution.mysql.test.js',
      'src/services/__tests__/clinicalFollowup.test.js','src/services/__tests__/coveringNoteAttestation.test.js','src/services/__tests__/noteContextFollowup.mysql.test.js','src/services/__tests__/importedIntakeDiagnosisRepair.test.js','src/controllers/__tests__/importedIntakeDiagnosisRepair.test.js','src/services/__tests__/clinicalDiagnosisSets.mysql.test.js','src/services/__tests__/currentClinicalDiagnoses.test.js','src/services/__tests__/clientClinicalContext.service.test.js','src/services/__tests__/clinicalDiagnosisPolicy.service.test.js'])]
  }
};
