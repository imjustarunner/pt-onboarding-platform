import vue from '@vitejs/plugin-vue';
export default {root:new URL('.',import.meta.url).pathname,plugins:[vue({template:{transformAssetUrls:{includeAbsolute:false}}})],
 resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
 test:{environment:'jsdom',restoreMocks:true,maxWorkers:2,setupFiles:['src/test/setup.js'],include:[
  'src/components/guardian/__tests__/GuardianCancellationDialog.test.js',
  'src/components/guardian/__tests__/GuardianAppointmentsPanel.test.js',
  'src/components/guardian/__tests__/GuardianSchoolCareBridge.test.js',
  'src/components/guardian/__tests__/FamilySchoolCareTeam.test.js',
  'src/components/schedule/__tests__/ScheduleBookingJobs.test.js',
  'src/components/schedule/__tests__/sessionNotificationEditor.test.js',
  'src/components/schedule/__tests__/SessionNotificationEditor.policy.test.js',
  'src/components/schedule/__tests__/AppointmentReminderSettings.test.js'
 ]}};
