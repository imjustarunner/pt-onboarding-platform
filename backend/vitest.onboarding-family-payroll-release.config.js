import supervision from './vitest.supervision-onboarding.config.js';
import family from './vitest.family-email-links.config.js';
import sso from './vitest.sso-message-routing-audit.config.js';
import bonus from './vitest.payroll-bonus.config.js';
import campaign from './vitest.portal-transition-campaign.config.js';
export default {...family,test:{...family.test,fileParallelism:false,maxWorkers:2,
 include:[...new Set([supervision,family,sso,bonus,campaign].flatMap(c=>c.test.include))],
 exclude:['**/node_modules/**','**/*.mysql.test.js'],hookTimeout:30000,testTimeout:30000}};
