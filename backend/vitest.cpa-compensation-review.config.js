export default {root:new URL('.',import.meta.url).pathname,resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},test:{environment:'node',include:[
  'src/services/__tests__/cpaMeetingReview.test.js','src/services/__tests__/cpaMeetingReview.mysql.test.js','src/services/__tests__/staffMeetingHistory.test.js',
  'src/services/__tests__/meetingCompensationPolicy.test.js','src/services/__tests__/meetingClaimRate.test.js','src/services/__tests__/payrollAudit.test.js'
]}};
