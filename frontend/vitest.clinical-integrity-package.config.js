import workspace from './vitest.clinical-note-integrity.config.js';
import auxiliary from './vitest.draft-concurrency.config.js';
import summary from './vitest.clinical-integrity.config.js';

// Inherits the explicit test-only asset resolver. Real assets and production
// build/visual acceptance remain separate gates in the complete repository.
export default {
  ...workspace,
  test: {
    ...workspace.test,
    fileParallelism: false,
    include: [...new Set([
      ...workspace.test.include,
      ...auxiliary.test.include,
      ...summary.test.include,
      'src/utils/__tests__/clinicalIntakeSource.test.js',
      'src/utils/__tests__/enrollmentPresentation.test.js',
      'src/components/clinical/__tests__/NoteAidClientContextPanel.test.js',
      'src/components/admin/__tests__/PhiDocumentsPanel.upload.test.js',
      'src/components/admin/__tests__/OfficeIntakeQueuePanel.retest.test.js',
      'src/components/admin/__tests__/OfficeIntakeQueuePanel.termination.test.js',
      'src/components/clinical/__tests__/H0002ScreeningReview.test.js'
    ])]
  }
};
