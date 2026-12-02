export default {root:new URL('.',import.meta.url).pathname,resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,restoreMocks:true,testTimeout:15000,hookTimeout:15000,include:[
 'src/controllers/__tests__/appointmentReschedule.policy.test.js','src/services/__tests__/scheduling.appointmentReschedule.test.js','src/services/__tests__/bookingConflictReview.test.js',
 'src/services/__tests__/scheduling.calendarSync.test.js','src/services/__tests__/scheduling.clinicalEdit.test.js',
 'src/services/__tests__/appointmentRoomFreeMove.test.js','src/services/__tests__/recordedTreatmentScale.test.js','src/services/__tests__/clientEnrollmentMerge.test.js','src/services/__tests__/clientAffiliationMerge.test.js',
 'src/services/__tests__/claimMdSignedIdentityMerge.test.js','src/services/__tests__/clinicalSessionServiceChange.mysql.test.js',
 'src/services/__tests__/clientClinicalMerge.mysql.test.js','src/services/__tests__/familyEnrollment.mysql.test.js',
 'src/services/__tests__/scheduling.scheduleNoticeBuffer.test.js','src/services/__tests__/scheduling.officeOccurrenceSeriesMove.test.js',
 'src/services/__tests__/scheduling.officeMove.test.js','src/services/__tests__/scheduling.officeMoveApproval.test.js','src/services/__tests__/scheduling.canonicalCalendarWindow.test.js'
]}};
