import base from './vitest.clinical-focus.config.js';
export default {...base,test:{...base.test,maxWorkers:2,include:[
  'src/services/__tests__/{clinicalDiagnosisSets.mysql,treatmentPlanApproval.mysql,treatmentPlanApproval,currentClinicalDiagnoses,clientClinicalContext.service,clinicalDiagnosisPolicy.service,clinicalNoteDiagnosisSnapshot,diagnosisReview.scope,clinicalDiagnosisPolicy.rules,planDiagnosisJustification,claimDiagnosisContinuity}.test.js',
  'src/controllers/__tests__/{claimMdReviewSnapshot,claimMdOriginalSigning}.test.js'
]}};
