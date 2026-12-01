import base from './vitest.scheduling-links-drafts.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
 'src/controllers/__tests__/staffDirectory.test.js',
 'src/services/__tests__/scheduling.googleMirrorTimeout.test.js',
 'src/services/__tests__/scheduling.googleConference.test.js',
 'src/services/__tests__/staffAppointmentMeet.test.js',
 'src/services/__tests__/auricwellAgendaImportRegression.test.js',
 'src/services/__tests__/providerDayPlanner.test.js'
]}};
