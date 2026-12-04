import base from './vitest.pm-plans-learning.config.js';import portal from './vitest.portal-tasks.config.js';
export default {...base,test:{...base.test,maxWorkers:2,include:[...portal.test.include,
'src/components/schedule/__tests__/officeSessionBookingFlow.test.js',
'src/components/clinical/__tests__/ClientClinicalContextEditor.test.js','src/components/clinical/__tests__/NoteAidGeneratedPlan.test.js','src/components/clinical/__tests__/NoteAidQuickSessionBar.test.js','src/components/clinical/__tests__/ClinicalNoteSupervisorReview.test.js',
'src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js','src/views/admin/__tests__/BillingWorkspaceView.test.js','src/components/admin/__tests__/ClaimMdWorkspace.test.js'
]}};
