import scheduling from './vitest.session-reschedule.config.js';
export default {...scheduling,root:new URL('.',import.meta.url).pathname,test:{...scheduling.test,fileParallelism:false,include:[...scheduling.test.include,
 'src/components/clinical/__tests__/NoteAidObjectiveRatings.test.js','src/utils/__tests__/familyPortalContext.test.js','src/components/clients/__tests__/ClientChartSwitcher.test.js',
 'src/utils/__tests__/noteAidTreatmentHelpers.test.js','src/utils/__tests__/narrivaActualTreatmentTime.test.js',
 'src/components/admin/__tests__/ClientNameDuplicatesPanel.workspace.test.js',
 'src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js'
]}};
