import base from './vitest.family-communications.config.js';
export default {...base,test:{...base.test,env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,include:[...base.test.include,
 'src/services/__tests__/familyPortalEmail.legacyLinks.test.js','src/services/__tests__/familyPortalEmail.appointmentUrl.test.js',
 'src/services/__tests__/scheduling.sessionJoinEmail.test.js',
 'src/services/__tests__/clinicalPortalSetupEmail.test.js',
 'src/services/__tests__/appointmentReplyFeeAcknowledgement.test.js'
]}};
