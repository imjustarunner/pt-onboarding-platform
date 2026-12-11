import delivery from './vitest.clinical-integrity-package-05.config.js';
import vue from '@vitejs/plugin-vue';

export default {
  ...delivery,
  plugins: [vue()],
  test: {
    ...delivery.test,
    include: [...new Set([...delivery.test.include,
      'src/views/__tests__/CoGuardianLearningInvite.test.js',
      'src/components/admin/clientChart/__tests__/ClientEhrBringUpToDatePanel.test.js',
      'src/components/clinical/__tests__/ClinicalNoteSupervisorReview.test.js',
      'src/components/clinical/__tests__/ClinicalNoteCosignReview.test.js',
      'src/components/clinical/__tests__/ClinicalNoteVersionHistory.test.js',
      'src/components/clinical/__tests__/ClinicalNoteReviewRequests.test.js',
      'src/components/clinical/__tests__/CoveringNoteSignature.test.js',
      'src/components/admin/clientChart/__tests__/ImportedDiagnosisReview.test.js',
      'src/components/admin/clientChart/__tests__/ClientIntakeNotePanel.review.test.js',
      'src/components/clinical/__tests__/IntakeSectionAmendments.test.js',
      'src/components/clinical/__tests__/ClinicalDiagnosisReviewPanel.test.js',
      'src/components/clinical/__tests__/ClinicalNoteAmendmentFlow.test.js'
    ])]
  }
};
