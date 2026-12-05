import base from './vitest.provider-referrals-release.config.js';
export default {...base,test:{...base.test,include:["src/services/__tests__/companyDocumentLearning.test.js", "src/controllers/__tests__/companyDocumentLearning.controller.test.js", "src/services/__tests__/learningAssignmentNotice.test.js"]}};
