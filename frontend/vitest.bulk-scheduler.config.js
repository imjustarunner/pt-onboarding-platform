import base from './vitest.auricwell-transition.config.js';
export default {...base,resolve:{...base.resolve,alias:{...base.resolve?.alias,'@':new URL('./src',import.meta.url).pathname}},test:{...base.test,include:[
 'src/components/schedule/__tests__/ProviderDayPlanner.test.js',
 'src/components/schedule/__tests__/scheduleLoading.test.js',
 'src/utils/__tests__/plannerLocationChoices.test.js',
 'src/components/admin/__tests__/AuricWellAgendaSearchSelect.test.js'
]}};
