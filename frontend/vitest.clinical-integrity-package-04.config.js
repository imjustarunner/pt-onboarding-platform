import previous from './vitest.clinical-integrity-package-03.config.js';
export default { ...previous, test: { ...previous.test, include: [...previous.test.include,
  'src/components/clinical/__tests__/NoteAidIntakeImportReview.test.js'] } };
