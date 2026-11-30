import base from './vitest.clinical-scheduling-readiness.config.js';
export default {...base,test:{...base.test,include:[
 'src/services/__tests__/schedulingLinksDrafts.mysql.test.js',
 'src/services/__tests__/schoolAppointmentTransition.test.js',
 'src/services/__tests__/scheduling.dayAbsencePolicy.test.js',
 'src/services/__tests__/auricwellAgendaImport.test.js',
 'src/services/__tests__/auricwellAgendaProviderAccess.test.js',
 'src/services/__tests__/appointmentOfficeReservation.test.js'
]}};
