import base from './vitest.support-duration-release.config.js';
import enrollment from './vitest.nlu-enrollment-retest.config.js';
import rooms from './vitest.room-session-clocks.config.js';
import approvals from './vitest.office-approvals.config.js';
export default {...base,test:{...base.test,include:[...new Set([...base.test.include,...enrollment.test.include,...rooms.test.include,...approvals.test.include,'src/views/__tests__/PublicIntakeFollowup.test.js','src/views/__tests__/PublicIntakeProviderSelection.test.js','src/components/clinical/__tests__/ClinicalDiagnosisSearch.test.js','src/components/clinical/__tests__/ClinicalDictationButton.test.js'])]}};
