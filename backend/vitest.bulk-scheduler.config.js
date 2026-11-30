import base from './vitest.clinical-scheduling-readiness.config.js';
import access from './vitest.transition-scheduling-access.config.js';
export default {...base,test:{...base.test,include:[
 ...access.test.include,
 'src/services/__tests__/bulkSchedulerRollout.mysql.test.js',
 'src/services/__tests__/scheduling.clientSessionBookingRollout.test.js',
 'src/services/__tests__/auricwellAgenda*.test.js',
 'src/services/__tests__/providerDayPlanner.test.js',
 'src/services/__tests__/schoolAppointmentTransition*.test.js',
 'src/services/__tests__/appointmentRecurrence.test.js'
]}};
