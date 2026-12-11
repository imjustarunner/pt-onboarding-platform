import vue from '@vitejs/plugin-vue';
export default {root:new URL('.',import.meta.url).pathname,plugins:[vue({template:{transformAssetUrls:false}})],test:{environment:'jsdom',restoreMocks:true,include:[
  'src/components/admin/__tests__/ClientUpdateModal.test.js','src/components/clients/__tests__/ClientAdultPortalInvite.test.js',
  'src/components/admin/__tests__/ClientReminderTextConsent.test.js','src/components/admin/__tests__/GuardianNotificationPreferences.test.js'
]}};
