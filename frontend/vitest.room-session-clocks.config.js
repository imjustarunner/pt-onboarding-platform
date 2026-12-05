import base from './vitest.office-session-supervision.config.js';
export default {...base,test:{...base.test,fileParallelism:false,include:[...base.test.include,
 'src/components/schedule/__tests__/scheduleLoading.test.js'
]}};
