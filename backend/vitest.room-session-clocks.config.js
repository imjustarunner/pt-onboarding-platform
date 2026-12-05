export default {root:new URL('.',import.meta.url).pathname,resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},test:{environment:'node',fileParallelism:false,include:[
 'src/services/__tests__/officeSessionClock.test.js',
 'src/services/__tests__/scheduling.ownedOfficeSession.test.js',
 'src/services/__tests__/scheduling.preciseOfficeSession.test.js',
 'src/services/__tests__/scheduling.officeBinding.test.js',
 'src/services/__tests__/scheduling.officeAutomaticBooking.mysql.test.js',
 'src/services/__tests__/scheduling.clinicalEdit.test.js'
]}};
