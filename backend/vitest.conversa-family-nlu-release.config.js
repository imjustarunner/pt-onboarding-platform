import family from './vitest.family-communications-release.config.js';
import sms from './vitest.sms-recipient-browse.config.js';
import consent from './vitest.client-text-consent.config.js';
import workspace from './vitest.messages-workspace.config.js';
import calendar from './vitest.calendar-display.config.js';
export default {...family,test:{...family.test,maxWorkers:2,testTimeout:30000,hookTimeout:60000,env:{SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1',NLU_EMAIL_BROWSER:'1'},include:[...new Set([...family.test.include,...sms.test.include,...consent.test.include,...workspace.test.include,...calendar.test.include,'src/services/__tests__/schoolAppointmentNotifications.test.js','src/services/__tests__/staffVerbalReminderConsent.mysql.test.js','src/controllers/__tests__/providerServicesDirectory.test.js','src/utils/__tests__/messaging.headers.test.js','src/services/__tests__/messaging.ssoCopy.test.js','src/services/__tests__/workspaceRelay.test.js','src/services/__tests__/clientPaymentSetup.test.js','src/services/__tests__/messaging.send.test.js','src/services/__tests__/workspaceRelayClinical.test.js','src/services/__tests__/messaging.vacationPolicy.test.js'])]}};
