import base from './vitest.scheduling-links-drafts.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
 'src/utils/__tests__/scheduleDirectoryScope.test.js',
 'src/components/schedule/__tests__/scheduleSettingsPrivacy.test.js'
]}};
