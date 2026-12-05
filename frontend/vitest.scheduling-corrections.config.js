import base from './vitest.virtual-session-booking.config.js';
export default {...base,test:{...base.test,fileParallelism:false,include:[...base.test.include,
 'src/components/schedule/__tests__/ScheduleBookingJobs.test.js',
 'src/views/__tests__/DashboardScheduleStartup.test.js',
 'src/composables/__tests__/useAppointmentChange.test.js',
 'src/composables/__tests__/AppointmentChangeWizard.test.js',
 'src/utils/__tests__/scheduleDirectoryScope.test.js',
 'src/components/schedule/__tests__/appointmentReschedule.test.js'
]}};
