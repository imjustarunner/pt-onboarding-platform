import base from './vitest.family-communications.config.js';
export default {...base,test:{...base.test,fileParallelism:false,include:[
'src/**/__tests__/appointmentVirtualRoom*.test.js',
'src/**/__tests__/appointmentBookingJobs*.test.js',
'src/**/__tests__/staffKioskArrivalSetup.test.js',
'src/**/__tests__/clientExchangeSms.test.js',
'src/**/__tests__/officeKioskCheckin.service.test.js',
'src/**/__tests__/messaging.staffCommunications.test.js',
'src/**/__tests__/messaging.checkinOptOut.test.js',
'src/**/__tests__/scheduling.recurringBookingNotices.test.js',
'src/**/__tests__/appointmentSeriesSummaryNote.test.js',
'src/**/__tests__/manualSessionReminder.test.js',
'src/**/__tests__/scheduling.appointmentChange*.test.js'
]}};
