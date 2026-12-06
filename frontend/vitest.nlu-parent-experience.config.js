import config from './vitest.nlu-enrollment-retest.config.js';
export default {...config,test:{...config.test,include:[...config.test.include,
 'src/services/__tests__/publicLearningCatalog.test.js',
 'src/components/enrollment/__tests__/TutoringPriceReview.test.js',
 'src/views/public/__tests__/NluPublicWebsite.test.js',
 'src/components/public/__tests__/ChooseProviderDirectory*.test.js',
 'src/components/public/__tests__/NluTutoringOverview.test.js',
 'src/components/public-intake/__tests__/TutoringEnrollmentNextSteps.test.js',
 'src/__tests__/App.{publicLogin,workspaceLoading}.test.js',
 'src/utils/__tests__/colorContrast.test.js',
 'src/constants/__tests__/structuredIntakeStepSpanish.test.js',
 'src/views/__tests__/PublicIntakeProviderSelection.test.js'
]}};
