export default {root:new URL('.',import.meta.url).pathname,resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,restoreMocks:true,include:[
 'src/controllers/__tests__/terminationTreatmentHistory.test.js','src/services/__tests__/clinicalWorkflowFollowup.test.js','src/services/__tests__/narrivaPlanDraft.test.js',
 'src/services/__tests__/scheduling.clinicalEdit.test.js','src/services/__tests__/scheduling.appointmentReschedule.test.js','src/services/__tests__/scheduling.calendarSync.test.js',
 'src/services/__tests__/officeClientAssignmentClarity.test.js','src/services/__tests__/providerServiceCaseload.test.js','src/services/__tests__/clinicalAppointmentAlerts.test.js','src/controllers/__tests__/treatmentPlanSupervisorAccess.test.js',
 'src/routes/__tests__/supportClinicalRoutes.test.js','src/controllers/__tests__/clientTermination.test.js'
]}};
