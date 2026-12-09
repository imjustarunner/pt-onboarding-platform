export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', restoreMocks: true, maxWorkers: 2, include: [
    'src/services/__tests__/savedSchoolEnrollmentReview.test.js',
    'src/services/__tests__/schoolEnrollmentRecovery.test.js',
    'src/services/__tests__/enrollmentReminderDelivery.test.js',
    'src/services/__tests__/intakeUnfinishedReminder.delivery.test.js',
    'src/services/__tests__/communicationRecordDelivery.test.js',
    'src/controllers/__tests__/savedSchoolEnrollmentAcceptance.test.js',
    'src/controllers/__tests__/savedSchoolEnrollmentFinalize.test.js',
    'src/models/__tests__/IntakeSubmission.finalization.test.js',
    'src/utils/__tests__/enrollmentSignerIdentity.test.js',
    'src/services/__tests__/schoolIntakeCommunications.test.js',
    'src/services/__tests__/enrollmentCompletion.confirmation.test.js',
    'src/services/__tests__/guardianAccess.packetCompletion.test.js',
    'src/controllers/__tests__/publicIntakeConsentSession.test.js',
    'src/controllers/__tests__/enrollmentCompletion.coGuardianRetry.test.js',
    'src/controllers/__tests__/enrollmentCompletion.coGuardianIntegrity.test.js',
    'src/controllers/__tests__/coachingInquiryFinalize.test.js',
    'src/controllers/__tests__/publicIntakeProgress.test.js',
    'src/controllers/__tests__/publicIntakeInsuranceReceipt.test.js',
    'src/services/__tests__/clientUpdate.smartDisclosure.test.js',
    'src/utils/__tests__/assignedSmartDisclosure.test.js'
  ] }
};
