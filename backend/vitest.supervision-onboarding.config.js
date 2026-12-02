import hiring from './vitest.hiring-workspace.config.js';
export default {...hiring,test:{...hiring.test,include:[...hiring.test.include,'src/services/__tests__/meetingSupervisionAgreementSigning*.test.js']}};
