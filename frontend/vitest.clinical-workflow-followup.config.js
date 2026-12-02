import {defineConfig} from 'vitest/config';import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},test:{environment:'jsdom',fileParallelism:false,restoreMocks:true,include:[
 'src/components/clinical/__tests__/ClinicalWorkflowFollowup.test.js','src/components/clinical/__tests__/NoteAidGeneratedPlan.test.js',
 'src/components/admin/__tests__/ClientReminderTextConsent.test.js','src/components/admin/__tests__/ClientTerminationWorkflow.test.js',
 'src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js','src/components/schedule/__tests__/scheduleLoading.test.js',
 'src/components/schedule/__tests__/AppointmentEditorShell.test.js','src/components/schedule/__tests__/appointmentReschedule.test.js',
 'src/config/__tests__/noteAidWorkspace.test.js'
]}});
