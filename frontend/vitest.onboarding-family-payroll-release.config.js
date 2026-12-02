import hiring from './vitest.hiring-workspace.config.js';
import sso from './vitest.sso-message-routing-audit.config.js';
export default {...sso,test:{...sso.test,maxWorkers:2,include:[...new Set([...hiring.test.include,...sso.test.include,
 'src/views/public/__tests__/NluPublicWebsite.test.js','src/auricwell/website/__tests__/hero-carousel.test.js',
 'src/auricwell/website/__tests__/therapy-examples.test.js'])]}};
