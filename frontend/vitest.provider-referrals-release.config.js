import coordinated from './vitest.coordinated-school-release.config.js';
import people from './vitest.people-ops-release.config.js';
import provider from './vitest.provider-referrals.config.js';
import interviews from './vitest.interview-video.config.js';
import hirePreview from './vitest.hire-document-preview.config.js';
import guardian from './vitest.guardian-resume.config.js';
import notes from './vitest.note-workspace.config.js';
export default {...coordinated,test:{...coordinated.test,fileParallelism:false,testTimeout:30000,hookTimeout:60000,include:[...new Set([...coordinated.test.include,...people.test.include,...provider.test.include,
 ...interviews.test.include,...hirePreview.test.include,
 ...guardian.test.include,...notes.test.include,
 'src/components/admin/__tests__/GuardianContactCard.test.js',
 'src/components/admin/__tests__/ClientReminderTextConsent.test.js',
 'src/components/admin/__tests__/SmsCampaignReadiness.test.js',
 'src/components/admin/__tests__/ClientCommunicationsTab.race.test.js',
 'src/components/messages/__tests__/EmailComposer.test.js',
 'src/components/messages/__tests__/EmailComposerDock.integration.test.js',
 'src/components/clinical/__tests__/DraftAppointmentRepair.test.js',
 'src/components/clinical/__tests__/ClinicalDiagnosisSearch.test.js',
 'src/components/clinical/__tests__/NoteAidTreatmentOptions.test.js',
 'src/mobile/__tests__/MobileClinicalWorkspace.test.js',
 'src/views/__tests__/NotesWorkspaceQueueLaunch.test.js',
 'src/views/__tests__/PublicIntakeInsuranceContinue.test.js',
 'src/components/admin/clientChart/__tests__/ClientRecordsUpdateLauncher.test.js',
 'src/components/documents/__tests__/PDF*.test.js',
 'src/views/admin/__tests__/InterviewHub*.test.js',
 'src/components/admin/__tests__/ClientSecureMessageAction.test.js',
 'src/components/schoolLifecycle/__tests__/schoolClientStatusDisplay.test.js',
 'src/utils/__tests__/noteAidLaunch.test.js','src/components/admin/clientChart/__tests__/ClientIntakeNotePanel.review.test.js','src/components/clinical/__tests__/NoteAidObjectiveRatings.test.js','src/components/clinical/__tests__/NoteAidGeneratedPlan.test.js','src/components/clinical/__tests__/ClinicalReviewContent.test.js','src/components/clinical/__tests__/TreatmentPlanApprovalPanel.test.js',])]}};
