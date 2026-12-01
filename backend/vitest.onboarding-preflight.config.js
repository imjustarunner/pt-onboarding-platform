export default {
 root:new URL('.',import.meta.url).pathname,
 cacheDir:process.env.PT_RELEASE_TEST_CACHE || new URL('./node_modules/.vite/onboarding-preflight',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',restoreMocks:true,maxWorkers:2,include:['src/**/__tests__/hire.*.test.js','src/services/__tests__/scheduling.clinicalEdit.test.js'],exclude:['**/*.mysql.test.js']}
};
