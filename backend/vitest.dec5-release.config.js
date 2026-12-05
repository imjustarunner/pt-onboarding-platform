import people from './vitest.people-followup.config.js';
import native from './vitest.people-followup-mysql.config.js';
import calendar from './vitest.calendar-display.config.js';
import nlu from './vitest.nlu-referral-enrollment.config.js';
export default {...nlu,test:{...nlu.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,include:[...new Set([...people.test.include,...native.test.include,...calendar.test.include,...nlu.test.include])]}};
