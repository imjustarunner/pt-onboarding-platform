import base from '../../frontend/vitest.kimi-readiness.config.js';
export default {
  ...base,
  resolve: { alias: { '@': new URL('../../frontend/src', import.meta.url).pathname } },
  test: { ...base.test, maxWorkers: 2, include: [...new Set([
    ...base.test.include,
    'src/views/__tests__/PublicIntake*.test.js',
    'src/utils/__tests__/intakeDocumentStep.test.js'
  ])] }
};
