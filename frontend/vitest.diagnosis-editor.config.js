import base from './vitest.note-context-followup.config.js';
export default {...base,test:{...base.test,include:[
  ...base.test.include,
  'src/components/admin/clientChart/__tests__/ClientChartShell.collapse.test.js',
  'src/components/clinical/__tests__/{TreatmentPlanApprovalPanel,NoteAidGeneratedPlan,ClinicalDiagnosisReviewPanel,ClinicalDiagnosisSetHistory,DiagnosisEvidenceEditor}.test.js'
]}};
