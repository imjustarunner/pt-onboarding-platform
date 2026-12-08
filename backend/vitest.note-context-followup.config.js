export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',fileParallelism:false,hookTimeout:30000,testTimeout:30000,include:[
  'src/services/__tests__/noteContextFollowup.mysql.test.js',
  'src/services/__tests__/diagnosisReview.scope.test.js',
  'src/services/__tests__/schedulingLinksDrafts.mysql.test.js',
  'src/services/__tests__/treatmentPlanAchievement.followup.test.js',
  'src/services/__tests__/narrivaReview.integration.test.js',
  'src/services/__tests__/narrivaGenerationGuidance.test.js',
  'src/services/__tests__/narrivaAccess.scope.test.js',
  'src/services/__tests__/narrivaSource.diagnosis.test.js',
  'src/services/__tests__/narrivaGenerationReceipt.test.js',
  'src/controllers/__tests__/objectiveObservation.test.js',
  'src/controllers/__tests__/clinicalData.sessionNoteRace.test.js',
  'src/services/__tests__/sessionAiPrivacy*.test.js',
  'src/services/__tests__/clinicalDiagnosisPolicy*.test.js'
 ]}
};
