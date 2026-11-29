import base from './vitest.nlu-hub-any-service.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
 'src/services/__tests__/nluTeachingTools.mysql.test.js',
 'src/services/__tests__/meetingClinical.mysql.test.js',
 'src/services/__tests__/sessionNotification.service.test.js',
 'src/services/__tests__/sessionNotification.recipientIsolation.test.js',
 'src/services/__tests__/appointmentFamilyRecipients.test.js'
]}};
