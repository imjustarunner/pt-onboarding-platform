import clinical from './vitest.clinical-workflow-followup.config.js';
import consent from './vitest.client-text-consent.config.js';
import start from './vitest.sms-start.config.js';
import rooms from './vitest.series-room.config.js';
export default {...clinical,test:{...clinical.test,include:[...new Set([...clinical.test.include,...consent.test.include,...start.test.include,...rooms.test.include,
 'src/services/__tests__/affiliatedSchoolEmail.test.js','src/services/__tests__/schoolContactReplyRouting.test.js','src/services/__tests__/calendarWorkEvents.test.js','src/services/__tests__/familyPortalEmail.notificationChoices.test.js'])],exclude:['**/*.mysql.test.js']}};
