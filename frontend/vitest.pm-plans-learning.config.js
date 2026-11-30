import vue from '@vitejs/plugin-vue';
export default {root:new URL('.',import.meta.url).pathname,plugins:[vue()],resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},test:{environment:'jsdom',restoreMocks:true,include:[
'src/utils/__tests__/treatmentPlanPathway.test.js',
'src/components/clinical/__tests__/TreatmentPlanPathwaySelect.test.js',
'src/components/admin/clientChart/__tests__/ClientUpdateAssignments.test.js',
'src/components/admin/clientChart/__tests__/ClientLearningOsPanel.editor.test.js',
'src/components/clinical/__tests__/NoteAidTreatmentPlanStandaloneModal.test.js',
'src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js',
'src/components/admin/clientChart/__tests__/ClientTreatmentPlansPanel.progress.test.js',
'src/components/guardian/__tests__/GuardianPlanProgress.test.js',
'src/components/clinical/__tests__/NoteAidTreatmentOptions.test.js',
'src/components/schedule/__tests__/virtualSessionBooking.test.js',
'src/components/schedule/__tests__/AppointmentEditorShell.test.js',
'src/components/schedule/__tests__/AppointmentLearningWorkspace.test.js',
'src/components/schedule/__tests__/AppointmentSessionActions.test.js',
'src/components/video/__tests__/VideoSessionRoom.test.js',
'src/views/tutoring/__tests__/VirtualTutoringEntry.test.js',
'src/views/tutoring/__tests__/InPersonSessionScope.test.js',
'src/components/tutoring/__tests__/TutoringSessionHub.test.js'
]}};
