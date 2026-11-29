export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', maxWorkers: 2, include: [
    'src/services/__tests__/clientTextConsent.test.js',
    'src/services/__tests__/guardianHelpContext.test.js',
    'src/services/__tests__/faxInboundReferral.test.js',
    'src/services/__tests__/importedGuardianAccount.test.js',
    'src/services/__tests__/smsAffirmativeConsentGate.test.js',
    'src/services/__tests__/notifyreSharedPreferences.test.js',
    'src/services/__tests__/schoolIntakeCommunications.test.js',
    'src/services/__tests__/chartPasteParser.test.js',
    'src/services/__tests__/clientChartImport.test.js',
    'src/services/__tests__/familyQuickTextEnrollment.test.js',
    'src/services/__tests__/schoolRoiRequestEmail.test.js',
    'src/services/__tests__/guardianNotificationSetup.test.js',
    'src/services/__tests__/staffVerbalReminderConsent.test.js',
    'src/services/__tests__/smsConsentVerbalGate.test.js',
    'src/services/__tests__/clientSmsStartConsent.test.js',
    'src/services/__tests__/clientSmsStartIntegration.test.js',
    'src/services/__tests__/importedGuardianNotifications.test.js',
    'src/services/__tests__/importedGuardianSmsGate.test.js',
    'src/services/__tests__/familyPortalEmail.notificationPage.test.js',
    'src/services/__tests__/messaging.familySmsConfirmation.test.js'
  ] }
};
