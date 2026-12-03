import coordinated from './vitest.coordinated-school-release.config.js';
import people from './vitest.people-ops-release.config.js';
import provider from './vitest.provider-referrals.config.js';
import guardian from './vitest.guardian-resume.config.js';
import mobile from './vitest.mobile-clinical.config.js';
export default {...coordinated,test:{...coordinated.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,include:[...new Set([...coordinated.test.include,...people.test.include,...provider.test.include,...guardian.test.include,...mobile.test.include,'src/services/__tests__/scheduling.claimReadiness.test.js','src/services/__tests__/providerPlanMerge.mysql.test.js','src/services/__tests__/providerReferralReadiness.mysql.test.js','src/services/__tests__/narrivaGenerationGuidance.test.js','src/models/__tests__/StudentLearningPlan.mysql.test.js','src/services/__tests__/clinicalRecordPdf.test.js','src/services/__tests__/narrivaPlanDraft.test.js'])]}};
