import base from './vitest.cancellation-notice-clarity.config.js';
export default {...base,test:{...base.test,fileParallelism:false,include:[
 ...base.test.include,
 'src/controllers/__tests__/scheduling.sharedOfficeBooking.test.js',
 'src/services/__tests__/scheduling.appointmentReschedule.test.js',
 'src/services/__tests__/scheduling.officeOccurrenceSeriesMove.test.js',
 'src/services/__tests__/scheduling.officeRoomAllocation.test.js',
 'src/services/__tests__/scheduling.officeMove.test.js',
 'src/services/__tests__/scheduling.officeBlockMove.test.js',
 'src/services/__tests__/scheduling.officeMoveApproval.test.js',
 'src/services/__tests__/scheduling.officeMoveEmail.test.js',
 'src/services/__tests__/officeRescheduleHours.mysql.test.js',
 'src/services/__tests__/scheduling.preciseOfficeSession.test.js',
 'src/services/__tests__/scheduling.ownedOfficeSession.test.js',
 'src/utils/__tests__/scheduling.officeSessionWindow.test.js',
 'src/controllers/__tests__/officeRescheduleTimezone.test.js'
]}};
