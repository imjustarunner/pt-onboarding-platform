import hub from './vitest.nlu-session-hub.config.js';
import rollout from './vitest.nlu-rollout.config.js';
export default {
  ...rollout,
  test: { ...rollout.test, maxWorkers: 2, include: [...new Set([...hub.test.include, ...rollout.test.include])] }
};
