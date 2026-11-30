import base from './vitest.family-refinement.config.js';
import school from './vitest.school-transition.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,...school.test.include,
 'src/components/clients/__tests__/ClientChartSwitcher.test.js','src/components/admin/__tests__/SchoolTransitionBatchSetup.test.js',
 'src/utils/__tests__/schoolCutoverRoster.test.js','src/utils/__tests__/schoolSessionSlip.test.js']}};
