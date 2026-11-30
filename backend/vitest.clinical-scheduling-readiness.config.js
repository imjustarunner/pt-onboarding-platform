import base from './vitest.family-communications.config.js';

export default {
  ...base,
  test: {
    ...base.test,
    fileParallelism: false,
    include: [
      'src/**/__tests__/auricwellAgenda*.test.js',
      'src/services/__tests__/providerDayPlanner.test.js',
      'src/**/__tests__/appointmentSeriesCancellation.test.js',
      'src/**/__tests__/appointmentRecurrence.test.js',
      'src/**/__tests__/appointmentSeriesDates*.test.js',
      'src/**/__tests__/clinicalSessionServiceChange*.test.js',
      'src/**/__tests__/claimMdClinicalVersionBilling.test.js',
      'src/**/__tests__/scheduling.clinicalLink.test.js',
      'src/**/__tests__/noteAidPlannedClaim*.test.js',
      'src/**/__tests__/sessionSupportingMaterials.test.js',
      'src/**/__tests__/narrivaSource*.test.js',
      'src/**/__tests__/clinicalNoteVersionBilling*.test.js',
      'src/**/__tests__/clinicalPortalSetupEmail.test.js',
    ]
  }
};
