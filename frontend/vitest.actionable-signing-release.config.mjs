import base from './vitest.conversa-candidate.config.mjs';
export default {...base,test:{...base.test,fileParallelism:false,maxWorkers:1,testTimeout:30000,hookTimeout:60000,include:[
  "src/components/clinical/__tests__/ClientClinicalContextEditor.test.js",
  "src/components/clinical/__tests__/ClinicalDiagnosisReviewPanel.test.js",
  "src/components/clinical/__tests__/ClinicalDraftReview.test.js",
  "src/components/clinical/__tests__/H0002ScreeningReview.test.js",
  "src/components/clinical/__tests__/IntakeSectionAmendments.test.js",
  "src/components/clinical/__tests__/NoteAidDocumentationQueue.test.js",
  "src/components/tasks/__tests__/TaskDetailSidePanel.opening.test.js",
  "src/utils/__tests__/noteAidSessionQueue.test.js",
  "src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js"
]}};
