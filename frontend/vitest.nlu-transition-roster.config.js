import base from './vitest.auricwell-transition.config.js';
export default {...base,test:{...base.test,include:[
 'src/components/admin/__tests__/AuricWellTransitionWorkbench.test.js',
 'src/components/admin/__tests__/TransitionWeekBoard.test.js'
]}};
