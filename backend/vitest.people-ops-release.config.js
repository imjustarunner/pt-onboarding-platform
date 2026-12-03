import hire from './vitest.hire.config.js';
export default {...hire,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{...hire.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,
  env:{SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1'},
  include:[...hire.test.include,'src/services/__tests__/plotlineTrainingStudio.test.js','src/services/__tests__/plotlinePipelineScope.test.js','src/services/__tests__/communicationRecordDelivery.test.js']}};
