import portal from './vitest.school-portal-fixes.config.js';
import reconcile from './vitest.school-reconciliation.config.js';
import speed from './vitest.workspace-speed.config.js';
import hiring from './vitest.hiring-workspace.config.js';
import clinical from './vitest.scheduling-clinical-merge.config.js';
export default {...portal,test:{...portal.test,restoreMocks:true,fileParallelism:false,testTimeout:30000,
 include:[...new Set([...portal.test.include,...reconcile.test.include,...speed.test.include,...hiring.test.include,...clinical.test.include])]}};
