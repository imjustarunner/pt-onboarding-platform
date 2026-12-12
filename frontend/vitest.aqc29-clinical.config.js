import base from './vitest.diagnosis-editor.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
  'src/views/__tests__/NotesWorkspaceQueueLaunch.test.js',
  'src/components/clinical/__tests__/NoteAidTreatmentOptions.test.js',
  'src/components/supervision/__tests__/SupervisionDocumentationPanel.test.js',
  'src/components/clinical/__tests__/NoteAidWorkQueuePanel.review.test.js',
  'src/components/admin/clientChart/__tests__/Aqc29ContactDates.test.js'
]}};
