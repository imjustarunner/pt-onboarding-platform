import base from './vitest.schedule-startup.config.js';
export default {...base,test:{...base.test,fileParallelism:false,include:[
 'src/services/__tests__/scheduling.cancellationNotifications.test.js',
 'src/services/__tests__/scheduling.scheduleNoticeBuffer.test.js',
 'src/services/__tests__/scheduling.changeService.test.js',
 'src/services/__tests__/appointmentSeriesCancellation.test.js',
 'src/services/__tests__/scheduling.cancellationStorage.test.js',
 'src/services/__tests__/scheduling.cancellationReceipts.test.js',
 'src/services/__tests__/scheduling.cancellationOutreach.test.js'
]}};
