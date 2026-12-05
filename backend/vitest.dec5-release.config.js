import people from './vitest.people-followup.config.js';
import native from './vitest.people-followup-mysql.config.js';
import calendar from './vitest.calendar-display.config.js';
import nlu from './vitest.nlu-referral-enrollment.config.js';
export default {...nlu,test:{...nlu.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,include:[...new Set(["src/controllers/__tests__/scheduling.teamCalendar.test.js","src/controllers/__tests__/enrollmentCompletion.coGuardianRetry.test.js","src/controllers/__tests__/schoolGuardianPolicy.email.test.js","src/controllers/__tests__/stripeLinkOwnerContext.test.js","src/controllers/__tests__/careInvitationCaptcha.test.js",...people.test.include,...native.test.include,...calendar.test.include,...nlu.test.include])]}};
