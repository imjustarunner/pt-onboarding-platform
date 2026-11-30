import baseline from './vitest.nov30-retest.config.js';
import vue from '@vitejs/plugin-vue';
export default {
  plugins:[vue()],resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
  test:{environment:'jsdom',restoreMocks:true,maxWorkers:2,env:{SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1'},
    include:[...new Set([...baseline.test.include,
      "src/components/schedule/__tests__/AppointmentSeriesDates.test.js",
      "src/components/schedule/__tests__/AppointmentVirtualRoom.test.js",
      "src/components/schedule/__tests__/AppointmentInfoPanel.policy.test.js",
      "src/components/schedule/__tests__/OfficeEventSessionNotePanel.test.js",
      "src/components/schedule/__tests__/AppointmentAttendanceLetter.test.js",
      "src/components/schedule/__tests__/appointmentReschedule.test.js",
      "src/components/schedule/__tests__/AppointmentSessionActions.test.js",
      "src/components/clinical/__tests__/ClinicalDictationButton.test.js",
      "src/components/clinical/__tests__/ClinicalSessionRecordingPanel.test.js",
      "src/composables/__tests__/AppointmentChangeWizard.test.js",
      "src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js",
])]
  }
};
