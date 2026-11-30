import base from './vitest.family-communications.config.js';
export default {...base,test:{...base.test,fileParallelism:false,include:['src/services/__tests__/faxAppointmentRelease.mysql.test.js']}};
