export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', restoreMocks: true, maxWorkers: 2, include: [
    'src/services/__tests__/sessionAiPrivacy.test.js',
    'src/services/__tests__/scheduling.careEligibility.test.js',
    'src/services/__tests__/bookingConflictReview.test.js',
    'src/services/__tests__/narrivaPlanDraft.test.js',
    'src/services/__tests__/narrivaGenerationGuidance.test.js',
    'src/services/__tests__/billingWorkItems.test.js',
    'src/controllers/__tests__/claimMdReviewSnapshot.test.js'
  ] }
};
