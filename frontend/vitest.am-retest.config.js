import base from './vitest.night-retest.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
 'src/components/admin/clientChart/__tests__/ClientRecordsOverview.receipts.test.js',
 'src/utils/__tests__/noteAidSessionQueue.test.js',
 'src/utils/__tests__/bookingRequestFailure.test.js'
]}};
