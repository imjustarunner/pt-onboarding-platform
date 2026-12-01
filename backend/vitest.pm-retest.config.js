import config from './vitest.early-retest.config.js';
export default {...config,test:{...config.test,include:[...config.test.include,'src/services/__tests__/clientCareReadAccess.test.js','src/utils/__tests__/supervisorOfficeAccess.test.js','src/services/__tests__/websiteChatAccess.test.js']}};
