import base from './vitest.pm-plans-learning.config.js';
export default {...base,test:{...base.test,maxWorkers:2,include:[
 'src/views/admin/__tests__/DiagnosisReview.conflict.test.js',
 'src/components/clinical/__tests__/NoteAidObjectiveRatings.test.js',
 'src/components/clinical/__tests__/NoteAidQuickSessionBar.test.js',
 'src/components/clinical/__tests__/ClientClinicalContextEditor.test.js',
 'src/components/clinical/__tests__/IntakeSectionAmendments.test.js',
 'src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js',
 'src/components/admin/clientChart/__tests__/ClientIntakeNotePanel.review.test.js',
 'src/components/clinical/__tests__/ClinicalNoteAmendmentFlow.test.js',
 'src/components/clinical/__tests__/ClinicalNoteVersionHistory.test.js'
]}};
