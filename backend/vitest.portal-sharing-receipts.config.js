export default {root:new URL('.',import.meta.url).pathname,resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},test:{environment:'node',restoreMocks:true,include:[
  'src/services/__tests__/clientUpdate.mysql.test.js','src/services/__tests__/clientUpdate.smartDisclosure.test.js',
  'src/services/__tests__/guardianAccountStatus.test.js','src/services/__tests__/portalInvitationReceipts.mysql.test.js','src/services/__tests__/staffVerbalReminderConsent.mysql.test.js',
  'src/services/__tests__/staffVerbalReminderConsent.test.js'
]}};
