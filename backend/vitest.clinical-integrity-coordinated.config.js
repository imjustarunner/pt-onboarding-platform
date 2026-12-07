import delivery from './vitest.clinical-integrity-package-05.config.js';
import progress from './vitest.full-progress-session.config.js';
import narriva from './vitest.narriva-risk.config.js';
import dates from './vitest.progress-note-date-mysql.config.js';
import staff from './vitest.appointment-staff-tools.config.js';

const suites = [delivery, progress, narriva, dates, staff];
export default {
  ...progress,
  test: {
    ...delivery.test,
    hookTimeout: 60000,
    include: [...new Set(suites.flatMap(suite => suite.test.include))]
  }
};
