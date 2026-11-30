export default {root:new URL('.',import.meta.url).pathname,resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},test:{environment:'node',restoreMocks:true,include:[
'src/services/__tests__/clientProgramRemoval.test.js',
'src/controllers/__tests__/treatmentPlanSupervisorAccess.test.js',
'src/services/__tests__/guardianAccess.learningPlans.test.js',
'src/services/__tests__/guardianAccess.learningPlans.mysql.test.js',
'src/models/__tests__/StudentLearningPlan.mysql.test.js',
'src/services/__tests__/treatmentPlanApproval.mysql.test.js',
'src/controllers/__tests__/treatmentPlanRevisionResume.test.js',
'src/controllers/__tests__/treatmentPlanStandaloneParse.test.js',
'src/services/__tests__/nluTutoringVideoChoice.test.js',
'src/services/__tests__/inPersonLearningWorkspace.test.js',
'src/services/__tests__/scheduling.appointmentVideoPolicy.test.js',
'src/services/__tests__/bookedTutoringRoom.test.js'
]}};
