import vue from '@vitejs/plugin-vue';
export default {
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue()],
  test: { environment: 'jsdom', restoreMocks: true, maxWorkers: 2, include: [
    'src/components/clinical/__tests__/ClinicalNoteVersionHistory.test.js',
    'src/components/clinical/__tests__/TreatmentPlanApprovalPanel.test.js',
    'src/components/clinical/__tests__/NoteAidObjectiveRatings.test.js',
    'src/components/clinical/__tests__/NoteAidTreatmentOptions.test.js',
    'src/components/clinical/__tests__/ClinicalDiagnosisFields.test.js',
    'src/components/clinical/__tests__/NarrivaDiagnosticCriteria.test.js',
    'src/components/clinical/__tests__/NoteAidWorkQueuePanel.review.test.js',
    'src/components/schedule/__tests__/OfficeEventSessionNotePanel.test.js',
    'src/composables/__tests__/AppointmentChangeWizard.test.js',
    'src/components/admin/__tests__/ClaimMdWorkspace.test.js',
    'src/components/schedule/__tests__/ScheduleBookingJobs.test.js',
    'src/views/admin/__tests__/BillingWorkspaceView.test.js',
    'src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js'
  ] }
};
