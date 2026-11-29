import hub from './vitest.nlu-session-hub.config.js';
import canvas from './vitest.nlu-canvas-review.config.js';
export default {
  ...canvas,
  test: { ...canvas.test, maxWorkers: 2, include: [...new Set([...hub.test.include, ...canvas.test.include])] }
};
