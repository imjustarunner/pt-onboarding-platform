import base from './vitest.conversa-coordinated-0203.config.js';
export default {...base,test:{...base.test,fileParallelism:false,maxWorkers:1,testTimeout:30000,hookTimeout:60000,include:[
  "src/controllers/__tests__/clinicalData.sessionNoteRace.test.js",
  "src/controllers/__tests__/clinicalDiagnosisPolicy.test.js",
  "src/models/__tests__/Task.myWorkScreeningVisibility.test.js",
  "src/services/__tests__/claimDiagnosisContinuity.test.js",
  "src/services/__tests__/claimMdH0002Screening.test.js",
  "src/services/__tests__/claimMdScreeningDisposition.test.js",
  "src/services/__tests__/clientExchangeSummary.test.js",
  "src/services/__tests__/clinicalDiagnosisPolicy.rules.test.js",
  "src/services/__tests__/clinicalDiagnosisPolicy.service.test.js",
  "src/services/__tests__/clinicalDraftReview.test.js",
  "src/services/__tests__/clinicalNoteDiagnosisSnapshot.test.js",
  "src/services/__tests__/clinicalWorkflowFollowup.test.js",
  "src/services/__tests__/currentClinicalDiagnoses.test.js",
  "src/services/__tests__/documentationQueue.sessionScope.test.js",
  "src/services/__tests__/h0002TaskAccess.test.js",
  "src/services/__tests__/intakeImport.administrative.test.js",
  "src/services/__tests__/medicalRecordList.imports.test.js",
  "src/services/__tests__/noteContextFollowup.mysql.test.js"
]}};
