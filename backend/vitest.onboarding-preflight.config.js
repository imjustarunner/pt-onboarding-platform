import office from './vitest.session-office-booking.config.js';
import intern from './vitest.intern-eligibility.config.js';
import consent from './vitest.client-text-consent.config.js';
import reminders from './vitest.mobile-verbal-reminders.config.js';
import hiring from './vitest.hiring-workspace.config.js';
import assignments from './vitest.assignment-access.config.js';
const combined=[...new Set([intern,consent,reminders,hiring,office,assignments].flatMap(c=>c.test.include))];
export default {
 root:new URL('.',import.meta.url).pathname,
 cacheDir:process.env.PT_RELEASE_TEST_CACHE || new URL('./node_modules/.vite/onboarding-preflight',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',pool:'forks',restoreMocks:true,maxWorkers:2,include:[...combined,'src/services/__tests__/sessionNotification.recipientIsolation.test.js','src/services/__tests__/appointmentFamilyRecipients.test.js','src/**/__tests__/hire.*.test.js','src/services/__tests__/scheduling.clinicalEdit.test.js',
 'src/services/__tests__/clientTerminationWorkflow.test.js','src/services/__tests__/clientTerminationDetails.test.js',
 'src/services/__tests__/clientExchangePosting.test.js','src/services/__tests__/clientExchangeTransfer.test.js',
 'src/services/__tests__/clientExchangeEssentials.test.js','src/services/__tests__/clientClosureReview.test.js',
 'src/services/__tests__/scheduling.terminationRoster.test.js','src/controllers/__tests__/clientTermination.test.js'
 ],exclude:['**/*.mysql.test.js']}
};
