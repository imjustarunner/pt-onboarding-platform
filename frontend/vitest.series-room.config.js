import vue from '@vitejs/plugin-vue';
export default {root:new URL('.',import.meta.url).pathname,plugins:[vue()],test:{environment:'jsdom',include:[
'src/components/schedule/__tests__/AppointmentVirtualRoom.test.js',
'src/components/schedule/__tests__/AppointmentVirtualLinkShare.test.js',
'src/components/schedule/__tests__/OfficeEventSessionNotePanel.test.js',
'src/utils/__tests__/scheduleDisplayDefaults.test.js'
]}};
