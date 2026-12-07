import base from './vitest.full-progress-session.config.js';

export default {
  ...base,
  test: { ...base.test, include: ['src/controllers/__tests__/progressNoteServiceDate.mysql.test.js'] }
};
