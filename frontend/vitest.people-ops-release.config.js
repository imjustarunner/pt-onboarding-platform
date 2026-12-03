import onboarding from './vitest.onboarding-preflight.config.js';
export default {...onboarding,test:{...onboarding.test,fileParallelism:false,testTimeout:30000,
 include:[...new Set([...onboarding.test.include,
  'src/views/__tests__/PlotlineTrainingStudio.test.js',
  'src/utils/__tests__/hiringInterviewTitle.test.js'])]}};
