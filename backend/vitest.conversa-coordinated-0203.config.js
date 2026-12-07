import access from './vitest.conversa-package-02.config.js';
export default {...access,test:{...access.test,fileParallelism:false,maxWorkers:1,
 include:[...new Set([...access.test.include,
 'src/services/__tests__/clinicalSmsOutcome.mysql.test.js',
 'src/services/__tests__/hubMessageQueue.protocol.mysql.test.js'])]}};
