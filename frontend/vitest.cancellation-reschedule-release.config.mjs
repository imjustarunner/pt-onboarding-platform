import base from './vitest.session-reschedule.config.js';
import startup from './vitest.schedule-startup.config.js';
export default {...base,root:new URL('.',import.meta.url).pathname,test:{...base.test,fileParallelism:false,include:[
 ...new Set([...base.test.include,...startup.test.include,
  'src/components/schedule/__tests__/scheduleOverlap.test.js'
 ])
]}};
