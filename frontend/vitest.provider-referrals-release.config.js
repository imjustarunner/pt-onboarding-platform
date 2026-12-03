import coordinated from './vitest.coordinated-school-release.config.js';
import people from './vitest.people-ops-release.config.js';
import provider from './vitest.provider-referrals.config.js';
export default {...coordinated,test:{...coordinated.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,include:[...new Set([...coordinated.test.include,...people.test.include,...provider.test.include,
 'src/utils/__tests__/noteAidLaunch.test.js','src/components/admin/clientChart/__tests__/ClientIntakeNotePanel.review.test.js','src/components/clinical/__tests__/NoteAidObjectiveRatings.test.js','src/components/clinical/__tests__/NoteAidGeneratedPlan.test.js','src/components/clinical/__tests__/ClinicalReviewContent.test.js','src/components/clinical/__tests__/TreatmentPlanApprovalPanel.test.js',])]}};
