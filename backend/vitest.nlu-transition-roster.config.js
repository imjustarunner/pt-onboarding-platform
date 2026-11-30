import base from './vitest.transition-week.config.js';
export default {...base,test:{...base.test,include:[
 'src/controllers/__tests__/providerScheduling.assignable.test.js',
 'src/services/__tests__/transitionWorkspace.test.js',
 'src/utils/__tests__/transitionPayrollRanking.test.js',
 'src/services/__tests__/auricwellAgendaProviderAccess.test.js',
 'src/services/__tests__/providerServiceOfferings.test.js',
 'src/services/__tests__/staffCareEligibility.test.js',
 'src/services/__tests__/melissaNluCare.mysql.test.js'
]}};
