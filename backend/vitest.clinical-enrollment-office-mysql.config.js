import base from './vitest.nlu-referral-enrollment.config.js';
export default {...base,test:{...base.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,include:[...base.test.include,'src/services/__tests__/scheduling.officeReconciliation.mysql.test.js','src/services/__tests__/scheduling.officeAutomaticBooking.mysql.test.js']}};
