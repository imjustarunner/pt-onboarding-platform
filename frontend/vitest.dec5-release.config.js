import base from './vitest.meeting-pdf-timezone-release.config.js';
import people from './vitest.people-followup.config.js';
import calendar from './vitest.calendar-display.config.js';
import nlu from './vitest.nlu-referral-enrollment.config.js';
export default {...base,test:{...base.test,testTimeout:30000,hookTimeout:60000,include:[...new Set(["src/components/schedule/__tests__/scheduleOverlap.test.js","src/components/schedule/__tests__/scheduleBlocks.test.js","src/components/schedule/__tests__/scheduleNluScope.test.js","src/constants/__tests__/officeIntakeSpanish.test.js","src/views/__tests__/PublicIntakeOptionalLabels.test.js","src/views/__tests__/PublicIntakeProviderSelection.test.js",...people.test.include,...calendar.test.include,...nlu.test.include,'src/components/clinical/__tests__/NoteAidGeneratedPlan.test.js','src/components/clinical/__tests__/NoteAidTreatmentPlanStandaloneModal.test.js','src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js'])]}};
