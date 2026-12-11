import base from './vitest.full-progress-session.config.js';
export default {...base, test: {...base.test, env: {SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1'}, include: [
  'src/services/__tests__/claimMdClinicalVersionBilling.test.js',
  'src/services/__tests__/assistantClinicalVersions.test.js',
  'src/services/__tests__/contactNoteBillability.test.js',
  'src/services/__tests__/scheduling.changeNote.test.js',
  'src/controllers/__tests__/officeReviewRoom.test.js',
  'src/controllers/__tests__/noteWorkspaceReadOnly.test.js'
]}};
