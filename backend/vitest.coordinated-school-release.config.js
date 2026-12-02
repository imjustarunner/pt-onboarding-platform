import portal from './vitest.school-portal-fixes.config.js';
import reconcile from './vitest.school-reconciliation.config.js';
import speed from './vitest.workspace-speed.config.js';
export default {...portal,test:{...portal.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,
 include:[...new Set([...portal.test.include,...reconcile.test.include,...speed.test.include,
 'src/services/__tests__/hire.packetRetention.test.js','src/services/__tests__/hire.prehireCandidateAccess.test.js',
 'src/services/__tests__/hire.portalReminder.test.js','src/services/__tests__/hire.portalReminder.mysql.test.js'])]}};
