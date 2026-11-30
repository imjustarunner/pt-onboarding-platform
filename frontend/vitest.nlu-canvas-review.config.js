import base from './vitest.nlu-rollout.config.js';

export default {
  ...base,
  test: {
    ...base.test,
    include: [
      ...base.test.include,
      'src/components/meetings/__tests__/CanvasReview.test.js',
      'src/components/schedule/__tests__/NluOvernightBooking.test.js',
      'src/components/clients/__tests__/ClientAgencyLogo.test.js',
      'src/components/tutoring/__tests__/*Enhancements.test.js',
      'src/components/tutoring/__tests__/LearningPlanIntegration.test.js',
      'src/components/tutoring/__tests__/LearningPlanWorkspace.test.js',
      'src/components/tutoring/__tests__/PlanTools.test.js'
    ]
  }
};
