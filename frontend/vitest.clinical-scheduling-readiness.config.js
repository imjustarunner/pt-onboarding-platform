import base from './vitest.family-communications.config.js';

export default {
  ...base,
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: {
    ...base.test,
    fileParallelism: false,
    include: [
      'src/**/__tests__/AuricWellAgendaImport.test.js',
      'src/**/__tests__/useAppointmentChange.test.js',
      'src/**/__tests__/AppointmentChangeWizard.test.js',
      'src/**/__tests__/SessionSupportingMaterials.test.js',
      'src/**/__tests__/OfficeEventSessionNotePanel.test.js',
      'src/**/__tests__/ClinicalNoteAmendmentFlow.test.js',
      'src/**/__tests__/sessionRecurrenceLabel.test.js',
      'src/**/__tests__/RecurrenceControls.test.js',
      'src/**/__tests__/ClinicalNoteGeneratorView.smoke.test.js',
      'src/**/__tests__/noteAidBillingAddons.test.js',
      'src/**/__tests__/scheduleAppointmentContext.test.js',
      'src/**/__tests__/scheduleLoading.test.js',
    ]
  }
};
