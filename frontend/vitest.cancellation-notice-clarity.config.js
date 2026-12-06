import base from './vitest.session-reschedule.config.js';
export default {...base,test:{...base.test,fileParallelism:false}};
