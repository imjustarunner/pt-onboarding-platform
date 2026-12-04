import base from './vitest.clinical-forms.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
'src/components/clients/__tests__/ClientPortalOverview.test.js','src/components/admin/__tests__/ClientUpdateModal.test.js','src/views/__tests__/PortalPasswordSetup.test.js',
'src/utils/__tests__/completePasswordTokenLogin.portal.test.js'
]}};
