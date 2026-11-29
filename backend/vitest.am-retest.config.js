import base from './vitest.night-retest.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
 'src/controllers/__tests__/appointmentBuildingOnly.test.js',
 'src/controllers/__tests__/treatmentPlanSupervisorAccess.test.js',
 'src/controllers/__tests__/treatmentPlanRevisionResume.test.js',
 'src/controllers/__tests__/claimMdSupervisorReviewAccess.test.js',
 'src/services/__tests__/billingReportClinicalSupervisor.test.js',
 'src/services/__tests__/narrivaScoring.test.js',
 'src/services/__tests__/narrivaReviewResults.test.js'
]}};
