export default {
  root: new URL('.', import.meta.url).pathname,
  test: { environment:'node', fileParallelism:false, include:[
    'src/services/__tests__/clinicalDraftHistory.test.js',
    'src/services/__tests__/clinicalDraftHistory.mysql.test.js',
    'src/controllers/__tests__/clinicalDraftHistoryRestore.test.js',
    'src/services/__tests__/copayAttendance.test.js'
  ] }
};
