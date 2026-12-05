import base from './vitest.schedule-startup.config.js';
export default {...base,test:{...base.test,fileParallelism:false,include:[
 'src/services/__tests__/scheduling.changeService.test.js',
 'src/services/__tests__/schedulingCorrections.mysql.test.js',
 'src/services/__tests__/scheduling.officeAutomaticBooking.mysql.test.js',
 'src/services/__tests__/appointmentRecurrence.test.js',
 'src/services/__tests__/appointmentSeriesCancellation.test.js',
 'src/services/__tests__/appointmentSeriesDates.test.js',
 'src/services/__tests__/appointmentOfficeDisposition.test.js',
 'src/services/__tests__/scheduling.appointmentReschedule.test.js',
 'src/controllers/__tests__/scheduling.appointmentReschedule.test.js',
 'src/controllers/__tests__/appointmentReschedule.policy.test.js',
 'src/services/__tests__/scheduling.officeMove.test.js',
 'src/services/__tests__/scheduling.preciseOfficeSession.test.js',
 'src/utils/__tests__/bookingServiceDuration.test.js',
 'src/services/__tests__/appointmentBookingJobs.test.js',
 'src/controllers/__tests__/scheduling.recurringBookingNotices.test.js',
 'src/controllers/__tests__/scheduling.sharedOfficeBooking.test.js',
 'src/services/__tests__/scheduling.ownedOfficeSessionJobs.test.js',
 'src/services/__tests__/scheduling.ownedOfficeSession.test.js',
 'src/services/__tests__/scheduling.officeAutomaticApproval.test.js'
]}};
