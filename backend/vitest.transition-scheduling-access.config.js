import base from './vitest.clinical-integrations.config.js';
export default {...base,test:{...base.test,include:[
 'src/services/__tests__/transitionSchedulingContext.test.js',
 'src/services/__tests__/transitionSchoolPlacement.test.js',
 'src/services/__tests__/staffCareEligibility.test.js',
 'src/services/__tests__/scheduling.careEligibility.test.js',
 'src/services/__tests__/scheduling.clientSessionBookingRollout.test.js',
 'src/services/__tests__/clinicalIntegration.catalog.test.js',
 'src/services/__tests__/clinicalIntegration.bookingOptions.test.js'
]}};
