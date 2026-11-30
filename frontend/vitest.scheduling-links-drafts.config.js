import base from './vitest.bulk-scheduler.config.js';
export default {...base,test:{...base.test,include:[
 'src/composables/__tests__/useSchedulingDraft.test.js',
 'src/components/schedule/__tests__/ProviderDayPlanner.test.js',
 'src/components/admin/__tests__/AuricWellAgendaImport.test.js',
 'src/components/admin/__tests__/AuricWellTransitionWorkbench.test.js',
 'src/components/schedule/__tests__/AppointmentOfficeReservation.test.js'
]}};
