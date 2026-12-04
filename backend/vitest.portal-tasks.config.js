export default {root:new URL('.',import.meta.url).pathname,resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},test:{environment:'node',fileParallelism:false,restoreMocks:true,env:{SKIP_DB_CONNECT:'1'},include:[
'src/services/__tests__/safetyPlans*.test.js',
'src/services/__tests__/clinicalPortalSetupEmail.test.js','src/services/__tests__/clientPortalContext.test.js',
'src/services/__tests__/clientUpdateAccess.test.js','src/services/__tests__/clientUpdateSelection.test.js','src/services/__tests__/clientUpdateDeliveryGate.test.js','src/services/__tests__/clientUpdate.smartDisclosure.test.js','src/controllers/__tests__/clientUpdateAccess.test.js','src/services/__tests__/portalShareNotice.test.js',
'src/services/__tests__/passwordRecovery*.test.js'
]}};
